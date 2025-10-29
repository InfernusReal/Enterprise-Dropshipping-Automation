import secondaryLogo from '../../assets/logos/IA-LABSCOOL.png'
import { Github, Twitter, Linkedin, Mail } from 'lucide-react'

const Footer = () => {
  return (
    <footer className='mt-24 border-t border-[var(--border-soft)] bg-white/80 backdrop-blur-xl'>
      <div className='mx-auto grid max-w-7xl grid-cols-1 gap-10 px-6 py-14 sm:px-10 md:grid-cols-4'>
        <div className='space-y-4'>
          <div className='flex items-center space-x-3'>
            <img src={secondaryLogo} alt='IA LABS Logo' className='h-9 w-auto' />
            <span className='text-lg font-semibold text-[#0f0f0f]'>IA LABS</span>
          </div>
          <p className='text-[0.9rem] leading-relaxed text-[var(--text-secondary)]'>
            Enterprise-grade dropshipping automation suite designed to keep your ops sharp and your margins sharper.
          </p>
          <div className='flex space-x-3 text-[var(--text-secondary)]'>
            {[Github, Twitter, Linkedin, Mail].map((Icon, idx) => (
              <a key={idx} href='#' className='hover-lift flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-soft)] bg-white transition-colors hover:text-black'>
                <Icon className='h-[18px] w-[18px]' />
              </a>
            ))}
          </div>
        </div>

        <FooterColumn title='Platform' links={['Dashboard', 'Analytics', 'Order Management', 'Inventory', 'Automation']} />
        <FooterColumn title='Services' links={['Microservices', 'ML Pricing', 'AliExpress Integration', 'Fulfillment', 'Notifications']} />
        <FooterColumn title='Support' links={['Documentation', 'API Reference', 'Help Center', 'Contact Support', 'System Status']} />
      </div>

      <div className='border-t border-[var(--border-soft)]'>
        <div className='mx-auto flex w-full max-w-7xl flex-col items-center justify-between gap-4 px-6 py-6 text-[0.8rem] text-[var(--text-secondary)] md:flex-row'>
          <span>� {new Date().getFullYear()} IA LABS. Automation reinvented.</span>
          <div className='flex items-center space-x-6'>
            <a href='#' className='hover:text-black'>Privacy</a>
            <a href='#' className='hover:text-black'>Terms</a>
            <a href='#' className='hover:text-black'>Cookies</a>
          </div>
        </div>
      </div>
    </footer>
  )
}

const FooterColumn = ({ title, links }) => (
  <div>
    <h3 className='mb-4 text-sm font-semibold uppercase tracking-widest text-[var(--text-secondary)]'>{title}</h3>
    <ul className='space-y-2 text-[0.9rem]'>
      {links.map((link) => (
        <li key={link}>
          <a href='#' className='text-[var(--text-secondary)] transition-colors hover:text-black'>
            {link}
          </a>
        </li>
      ))}
    </ul>
  </div>
)

export default Footer
