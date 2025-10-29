import { Bell, Search, User, Settings } from 'lucide-react'

const Header = ({ onMenuClick }) => {
  return (
    <header className='fixed left-0 right-0 top-0 z-30 border-b border-[var(--border-soft)] bg-white/90 backdrop-blur-xl'>
      <div className='mx-auto flex h-20 w-full max-w-7xl items-center justify-between px-6 lg:px-10'>
        <div className='flex flex-1 items-center max-w-xl'>
          <div className='relative w-full group'>
            <Search className='absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--text-secondary)] transition-colors group-focus-within:text-black' />
            <input
              type='text'
              placeholder='Search orders, products, services...'
              className='w-full rounded-[18px] border border-[var(--border-soft)] bg-white/70 px-12 py-[12px] text-[0.95rem] text-[var(--text-primary)] shadow-[0_10px_30px_rgba(15,15,15,0.08)] outline-none transition-all placeholder:text-[var(--text-secondary)] focus:border-black focus:bg-white'
            />
          </div>
        </div>

        <div className='ml-6 hidden items-center space-x-4 md:flex'>
          <button className='hover-lift relative flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-soft)] bg-white text-[var(--text-secondary)] transition-colors hover:text-black'>
            <Bell className='h-[18px] w-[18px]' />
            <span className='absolute right-2 top-2 inline-flex h-2 w-2 rounded-full bg-rose-500'></span>
          </button>

          <button className='hover-lift flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-soft)] bg-white text-[var(--text-secondary)] transition-colors hover:text-black'>
            <Settings className='h-[18px] w-[18px]' />
          </button>

          <div className='flex items-center space-x-3 rounded-[18px] border border-[var(--border-soft)] bg-white px-4 py-2 shadow-sm'>
            <div className='text-right text-sm'>
              <p className='font-semibold text-[var(--text-primary)]'>Admin User</p>
              <p className='text-[0.7rem] text-[var(--text-secondary)]'>Enterprise</p>
            </div>
            <div className='flex h-10 w-10 items-center justify-center rounded-full border border-black/10 bg-black text-white'>
              <User className='h-[18px] w-[18px]' />
            </div>
          </div>
        </div>

        <button
          onClick={onMenuClick}
          className='ml-4 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-soft)] bg-white text-[var(--text-secondary)] shadow-sm transition-colors hover:text-black md:hidden'
        >
          <span className='sr-only'>Open navigation</span>
          <div className='flex flex-col space-y-1.5'>
            <span className='block h-[2px] w-5 rounded bg-black'></span>
            <span className='block h-[2px] w-4 rounded bg-black'></span>
            <span className='block h-[2px] w-5 rounded bg-black'></span>
          </div>
        </button>
      </div>
    </header>
  )
}

export default Header
