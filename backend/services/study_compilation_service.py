"""Persistent single-worker queue for adaptive StudyMe compilation."""
import logging,os,shutil,threading,time,uuid
from datetime import datetime,timedelta
from pathlib import Path
from db.session import SessionLocal,IS_POSTGRES
from db.models.chapter_upload import ChapterUpload
from db.models.study_compilation import StudyCompilation
logger=logging.getLogger(__name__);ROOT=Path(__file__).resolve().parent.parent/'uploads/study_compiler';SOURCES=ROOT/'sources';WORK=ROOT/'work';SOURCES.mkdir(parents=True,exist_ok=True);WORK.mkdir(parents=True,exist_ok=True)
POLL=int(os.getenv('STUDY_COMPILER_POLL_SECONDS','5'));STALE=int(os.getenv('STUDY_COMPILER_STALE_MINUTES','30'))

def enqueue_compilation(session,upload,original_path):
    row=session.query(StudyCompilation).filter_by(upload_id=str(upload.id)).first()
    if row:return row
    source=Path(original_path);cid=str(uuid.uuid4());target=SOURCES/f'{cid}{source.suffix.lower()}';shutil.copy2(source,target);now=datetime.utcnow()
    row=StudyCompilation(id=cid,upload_id=str(upload.id),college_id=getattr(upload,'college_id','icfai') or 'icfai',status='waiting_legacy',stage='queued',source_path=str(target),compiled_topics={},topic_states={},normalization_results={},diagnostics={},publish_report={},scheduled_at=now,created_at=now,updated_at=now);session.add(row);session.flush();return row

def release_compilation(upload_id):
    with SessionLocal() as s:
        row=s.query(StudyCompilation).filter_by(upload_id=str(upload_id)).first()
        if not row or row.status!='waiting_legacy':return False
        if not row.source_path or not Path(row.source_path).exists():row.status='failed';row.last_error='Compiler source copy missing';s.commit();return False
        row.status='pending';row.stage='queued';row.scheduled_at=datetime.utcnow();row.updated_at=datetime.utcnow();s.commit()
    worker.wake();return True

def _reclaim():
    with SessionLocal() as s:
        rows=s.query(StudyCompilation).filter(StudyCompilation.status=='processing',StudyCompilation.heartbeat_at<datetime.utcnow()-timedelta(minutes=STALE)).all()
        for r in rows:r.status='pending';r.stage='queued';r.scheduled_at=datetime.utcnow();r.last_error='Recovered interrupted job'
        s.commit();return len(rows)

def _claim():
    with SessionLocal() as s:
        q=s.query(StudyCompilation).filter(StudyCompilation.status=='pending',StudyCompilation.scheduled_at<=datetime.utcnow()).order_by(StudyCompilation.scheduled_at)
        if IS_POSTGRES:q=q.with_for_update(skip_locked=True)
        r=q.first()
        if not r:return None
        now=datetime.utcnow();r.status='processing';r.stage='extracting';r.attempts=(r.attempts or 0)+1;r.started_at=r.started_at or now;r.heartbeat_at=now;r.updated_at=now;s.commit();return str(r.id)

def _progress(cid,stage,current,total,payload):
    with SessionLocal() as s:
        r=s.get(StudyCompilation,cid)
        if not r:return
        r.stage=stage;r.progress_current=current;r.progress_total=total;r.heartbeat_at=datetime.utcnow();r.updated_at=datetime.utcnow()
        for f in ('source_document','chapter_map','compiled_topics','topic_states','normalization_results','diagnostics','publish_report'):
            if f in payload:setattr(r,f,payload[f])
        s.commit()

def run_compilation(cid):
    from studyme_compiler.pipeline import compile_document
    with SessionLocal() as s:
        r=s.get(StudyCompilation,cid);u=s.get(ChapterUpload,r.upload_id) if r else None
        if not r or not u or not r.source_path or not Path(r.source_path).exists():raise RuntimeError('Upload or compiler source missing')
        values=(Path(r.source_path),str(u.id),u.chapter_title or u.chapter_key.replace('-',' ').title(),r.source_document,r.chapter_map,r.compiled_topics or {})
    result=compile_document(values[0],values[1],values[2],WORK/cid,lambda a,b,c,d:_progress(cid,a,b,c,d),values[3],values[4],values[5])
    with SessionLocal() as s:
        r=s.get(StudyCompilation,cid);now=datetime.utcnow()
        for f in ('source_document','chapter_map','compiled_topics','topic_states','normalization_results','diagnostics','publish_report'):setattr(r,f,result[f])
        r.status=result['status'];r.stage='complete';r.progress_current=result['publish_report']['total_topics'];r.progress_total=r.progress_current;r.completed_at=now;r.heartbeat_at=now;r.last_error=None;s.commit();Path(r.source_path).unlink(missing_ok=True);r.source_path=None;s.commit();shutil.rmtree(WORK/cid,ignore_errors=True)

def _failed(cid,exc):
    logger.error('[StudyCompiler] %s failed: %s',cid,exc,exc_info=True)
    with SessionLocal() as s:
        r=s.get(StudyCompilation,cid)
        if not r:return
        r.last_error=str(exc)[:2000];r.updated_at=datetime.utcnow();r.heartbeat_at=datetime.utcnow()
        if r.attempts<r.max_attempts and r.source_path and Path(r.source_path).exists():r.status='pending';r.stage='queued';r.scheduled_at=datetime.utcnow()+timedelta(seconds=min(900,60*2**max(0,r.attempts-1)))
        else:r.status='failed';r.stage='failed';r.completed_at=datetime.utcnow()
        s.commit()

class Worker:
    def __init__(self):self.stop_event=threading.Event();self.wake_event=threading.Event();self.thread=None
    def start(self):
        if self.thread and self.thread.is_alive():return
        _reclaim();self.stop_event.clear();self.thread=threading.Thread(target=self.loop,name='study-compiler',daemon=True);self.thread.start()
    def stop(self):
        self.stop_event.set();self.wake();self.thread and self.thread.join(timeout=10)
    def wake(self):self.wake_event.set()
    def loop(self):
        while not self.stop_event.is_set():
            cid=_claim()
            if cid:
                try:run_compilation(cid)
                except Exception as e:_failed(cid,e)
                continue
            self.wake_event.wait(POLL);self.wake_event.clear()
worker=Worker()
