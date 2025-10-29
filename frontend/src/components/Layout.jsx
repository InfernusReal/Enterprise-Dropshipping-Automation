import { useState } from 'react'
import Sidebar from './Sidebar/Sidebar'
import Header from './Header/Header'
import Footer from './Footer/Footer'

const Layout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className='relative min-h-screen overflow-hidden text-[#0f0f0f]'>
      <div className='pointer-events-none absolute inset-0 -z-10'>
        <div className='absolute -top-32 -left-40 h-96 w-96 rounded-full bg-white/55 blur-[130px]' />
        <div className='absolute top-1/2 right-[-15%] h-[420px] w-[420px] rounded-full bg-[#f2f2f2] blur-[150px]' />
        <div className='absolute bottom-[-20%] left-1/2 h-[380px] w-[380px] -translate-x-1/2 rounded-full bg-white/45 blur-[150px]' />
      </div>

      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />

      <div className='relative transition-all lg:ml-72'>
        <Header onMenuClick={() => setSidebarOpen(true)} />

        <main className='px-5 pb-16 pt-24 md:px-8 lg:px-12'>
          <div className='mx-auto w-full max-w-7xl space-y-12'>{children}</div>
        </main>

        <Footer />
      </div>
    </div>
  )
}

export default Layout
