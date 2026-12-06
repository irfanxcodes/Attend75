import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

function Loading() {
  const navigate = useNavigate()

  useEffect(() => {
    // Login already returned complete attendance data. Redirect on the next
    // render instead of adding an artificial two-second delay.
    navigate('/dashboard', { replace: true })
  }, [navigate])

  return (
    <section className="flex min-h-dvh items-center justify-center bg-[#4B467C] px-4 sm:px-6">
      <div className="flex flex-col items-center gap-[14px] text-center">
        <p className="text-base font-medium tracking-[0.5px] text-[#E8A08C] sm:text-[17px]">Opening Dashboard</p>
        <span className="inline-flex text-xl leading-none text-[#E8A08C] animate-hourglass">⌛</span>
      </div>
    </section>
  )
}

export default Loading
