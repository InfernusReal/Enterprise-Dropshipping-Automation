import { useState } from "react"
import {
  Home,
  BarChart3,
  Package,
  Settings,
  Users,
  ShoppingCart,
  Activity,
  LayoutGrid,
} from "lucide-react"
import mainLogo from "../../assets/logos/WHAAAAAAAAAATIALABS.png"

const Sidebar = ({ isOpen, setIsOpen }) => {
  const [activeItem, setActiveItem] = useState("dashboard")

  const menuItems = [
    { id: "dashboard", label: "Dashboard", icon: Home, href: "#dashboard" },
    { id: "analytics", label: "Analytics", icon: BarChart3, href: "#analytics" },
    { id: "orders", label: "Orders", icon: ShoppingCart, href: "#orders" },
    { id: "products", label: "Products", icon: Package, href: "#products" },
    { id: "automation", label: "Automation", icon: Activity, href: "#automation" },
    { id: "users", label: "Users", icon: Users, href: "#users" },
    { id: "insights", label: "Insights", icon: LayoutGrid, href: "#insights" },
    { id: "settings", label: "Settings", icon: Settings, href: "#settings" },
  ]

  const handleItemClick = (item) => {
    setActiveItem(item.id)
    if (window.innerWidth < 1024) {
      setIsOpen(false)
    }
  }

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm lg:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}

      <aside
        className={`fixed top-24 bottom-4 left-4 z-50 flex w-[18rem] flex-col rounded-[24px] border border-[var(--border-soft)] bg-white/90 shadow-[0_20px_60px_rgba(15,15,15,0.09)] backdrop-blur-xl transition-transform duration-300 ease-out ${
          isOpen ? "translate-x-0" : "-translate-x-[120%] lg:translate-x-0"
        }`}
      >
        <div className="flex items-center justify-between px-6 pt-6">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 overflow-hidden rounded-full border border-black/10 shadow-inner">
              <img src={mainLogo} alt="IA LABS" className="h-full w-full object-cover" />
            </div>
            <div>
              <span className="text-[0.75rem] uppercase tracking-[0.3em] text-[var(--text-secondary)]">IA LABS</span>
              <p className="text-lg font-semibold leading-tight text-[#0f0f0f]">Automation Suite</p>
            </div>
          </div>
          <button
            onClick={() => setIsOpen(false)}
            className="rounded-full border border-black/10 p-2 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:bg-black hover:text-white lg:hidden"
          >
            X
          </button>
        </div>

        <nav className="mt-8 flex-1 overflow-y-auto px-5">
          <ul className="space-y-2.5 pt-2 pb-2">
            {menuItems.map((item) => {
              const Icon = item.icon
              const isActive = activeItem === item.id

              return (
                <li key={item.id}>
                  <a
                    href={item.href}
                    onClick={(event) => {
                      event.preventDefault()
                      handleItemClick(item)
                    }}
                    className={`flex items-center space-x-3 rounded-[18px] px-4 py-3 text-sm font-medium transition-all duration-300 hover-lift ${
                      isActive
                        ? "bg-[#0f0f0f] text-white shadow-[0_16px_32px_rgba(15,15,15,0.14)]"
                        : "text-[var(--text-secondary)] hover:bg-black/5 hover:text-[#0f0f0f]"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 items-center justify-center rounded-[14px] border ${
                        isActive ? "border-white/10 bg-white/10 text-white" : "border-black/10 text-[#0f0f0f]"
                      }`}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <span>{item.label}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="mt-6 px-5 pb-6">
          <div className="rounded-[20px] border border-[var(--border-soft)] bg-white/90 p-4 shadow-[0_12px_32px_rgba(15,15,15,0.08)]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-widest text-[var(--text-secondary)]">Workspace</p>
                <p className="mt-1 text-base font-semibold text-[#0f0f0f]">Admin User</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-black/10 text-sm font-semibold text-[#0f0f0f]">
                A
              </div>
            </div>
            <div className="space-y-2 text-[0.75rem] text-[var(--text-secondary)]">
              <div className="flex items-center justify-between">
                <span>Plan</span>
                <span className="rounded-full bg-black px-3 py-1 text-xs font-semibold text-white">Enterprise</span>
              </div>
              <div className="flex items-center justify-between">
                <span>System status</span>
                <span className="flex items-center gap-1 text-[0.7rem] font-medium text-emerald-500">
                  <span className="inline-flex h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Online
                </span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <button
        onClick={() => setIsOpen(true)}
        className="fixed left-5 top-5 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white shadow-[0_12px_30px_rgba(15,15,15,0.12)] backdrop-blur lg:hidden"
      >
        <span className="sr-only">Open sidebar</span>
        <div className="flex flex-col space-y-1.5">
          <span className="block h-[2px] w-5 rounded bg-black"></span>
          <span className="block h-[2px] w-4 rounded bg-black"></span>
          <span className="block h-[2px] w-5 rounded bg-black"></span>
        </div>
      </button>
    </>
  )
}

export default Sidebar
