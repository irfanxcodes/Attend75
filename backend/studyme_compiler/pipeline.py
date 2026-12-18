"""Resumable production compiler for source-grounded adaptive lessons."""
from pathlib import Path
from dataclasses import asdict
import re
from .models import SourceDocument,ChapterMap,NumericalFamily,SourceWarningBlock
from .extract import extract_pdf
from .vision import recover_vision_pages
from .map_chapter import compile_chapter_map
from .compile_topic import compile_topic
from .normalize import normalize_family,verify_normalized,compare_claimed,build_verified_method
from .router import ModelRouter
COMPILER_VERSION="adaptive-v1"


def _family(m,t):
    if not m.numerical_families:return None
    tw={w for w in re.findall(r'[a-z]+',t.title.lower()) if len(w)>3}; tp=set(t.source.pages)
    return max(m.numerical_families,key=lambda f:(len(tp&set(f.source.pages)),len(tw&{w for w in re.findall(r'[a-z]+',f.title.lower()) if len(w)>3})))

def _needs(t,nature): return nature in ('numerical','mixed') and ('worked_problem' in {r.type for r in t.representations} or bool(re.search(r'\b(example|problem|exercise|solution)\b',t.title,re.I)))
def _pseudo(t,f): return NumericalFamily(id=f'topic-{t.id}',title=t.title,source=t.source,recognition_cues=f.recognition_cues,formula_as_printed=f.formula_as_printed,method_steps_as_printed=f.method_steps_as_printed,observed_variations=f.observed_variations,verification_plugin=f.verification_plugin)

def _publish(compiled,topic,verified,diffs,attempted):
    out=compiled.model_copy(deep=True); removed=[]
    if verified:
        kept=[]
        for b in out.blocks:
            if b.type=='worked_method':removed.append(b.title)
            else:kept.append(b)
        if diffs: kept.insert(0,SourceWarningBlock(type='source_warning',title='Source calculation check',source_statement="The source result differs from deterministic recomputation.",verified_finding='; '.join(diffs),impact='The verified result is used below.',source=topic.source))
        kept.append(verified);out.blocks=kept
        return out,{'status':'verified','publishable':True,'reasons':[],'removed_blocks':removed,'verified_blocks':[verified.title]}
    worked=[b for b in out.blocks if b.type=='worked_method']
    if worked: out.blocks=[b for b in out.blocks if b.type!='worked_method'];removed=[b.title for b in worked]
    if attempted or worked:return out,{'status':'method_only' if out.blocks else 'blocked','publishable':bool(out.blocks),'reasons':['Worked result withheld because it did not pass verification.'],'removed_blocks':removed,'verified_blocks':[]}
    return out,{'status':'source_grounded','publishable':bool(out.blocks),'reasons':[],'removed_blocks':[],'verified_blocks':[]}

def compile_document(source_path,source_id,title_hint,work_dir,progress,existing_source=None,existing_map=None,existing_topics=None):
    work_dir=Path(work_dir);work_dir.mkdir(parents=True,exist_ok=True);router=ModelRouter(work_dir/'model_cache');topics=dict(existing_topics or {});states={};normalizations={};diagnostics={'compiler_version':COMPILER_VERSION}
    progress('extracting',0,0,{})
    if existing_source:doc=SourceDocument.model_validate(existing_source)
    else:
        src=Path(source_path)
        if src.suffix.lower()!='.pdf':
            from services.slide_renderer import _libreoffice_convert_to_pdf
            out=work_dir/'converted';out.mkdir(exist_ok=True);converted=_libreoffice_convert_to_pdf(str(src),str(out))
            if not converted:raise RuntimeError('Could not convert Office file to PDF for adaptive compilation')
            src=Path(converted)
        doc=extract_pdf(source_id,title_hint,src,work_dir/'pages')
    if any(p.needs_vision and not p.recovered_text for p in doc.pages):doc=recover_vision_pages(doc,router)
    progress('extracting',1,1,{'source_document':doc.model_dump(mode='json')})
    progress('mapping',0,1,{})
    if existing_map:m=ChapterMap.model_validate(existing_map);md={'resumed':True}
    else:
        m,diag=compile_chapter_map(doc,router);md=asdict(diag)
        if not m:raise RuntimeError(f'Chapter map failed: {diag.validation_errors}')
    progress('mapping',1,1,{'source_document':doc.model_dump(mode='json'),'chapter_map':m.model_dump(mode='json'),'diagnostics':{**diagnostics,'map':md}})
    total=len(m.source_order_topic_ids)
    for i,tid in enumerate(m.source_order_topic_ids,1):
        t=next(x for x in m.topics if x.id==tid)
        if tid in topics:states[tid]={'status':'ready','publish_status':topics[tid]['publish_status']};progress('compiling_topics',i,total,{'compiled_topics':topics,'topic_states':states});continue
        doc=recover_vision_pages(doc,router,page_numbers=set(t.source.pages),include_helpful=True);states[tid]={'status':'compiling','publish_status':None};progress('compiling_topics',i-1,total,{'source_document':doc.model_dump(mode='json'),'topic_states':states})
        compiled,cdiag=compile_topic(doc,t,m.chapter_nature,router);diagnostics[f'topic:{tid}']=asdict(cdiag)
        if not compiled:states[tid]={'status':'blocked','publish_status':'blocked','reason':'This topic could not be compiled safely.'};progress('compiling_topics',i,total,{'topic_states':states,'diagnostics':diagnostics});continue
        attempted=_needs(t,m.chapter_nature);verified=None;diffs=[]
        if attempted and (f:=_family(m,t)):
            problem,ndiag=normalize_family(doc,m,_pseudo(t,f),router);item={'diagnostics':asdict(ndiag),'normalized':None,'verification':None}
            if problem:
                v=verify_normalized(problem);diffs=compare_claimed(problem,v);item.update({'normalized':problem.model_dump(mode='json'),'verification':v.model_dump(mode='json'),'source_discrepancies':diffs})
                if v.verified:verified=build_verified_method(problem,v)
            normalizations[tid]=item
        projected,gate=_publish(compiled,t,verified,diffs,attempted)
        if gate['publishable']:topics[tid]={'topic':projected.model_dump(mode='json'),'publish_status':gate['status'],'gate':gate};states[tid]={'status':'ready','publish_status':gate['status']}
        else:states[tid]={'status':'blocked','publish_status':'blocked','reason':'Withheld because it did not pass verification.'}
        progress('compiling_topics',i,total,{'source_document':doc.model_dump(mode='json'),'compiled_topics':topics,'topic_states':states,'normalization_results':normalizations,'diagnostics':diagnostics})
    report={'total_topics':total,'publishable_topics':len(topics),'blocked_topics':total-len(topics),'complete':len(topics)==total}
    return {'source_document':doc.model_dump(mode='json'),'chapter_map':m.model_dump(mode='json'),'compiled_topics':topics,'topic_states':states,'normalization_results':normalizations,'diagnostics':diagnostics,'publish_report':report,'status':'ready' if report['complete'] else 'partial' if topics else 'failed'}
