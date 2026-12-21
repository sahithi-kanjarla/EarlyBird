import {
  Award,
  Briefcase,
  LayoutDashboard,
  ListChecks,
  Newspaper,
  Rocket,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

export type Page = 'today' | 'jobs' | 'startups' | 'programs' | 'news' | 'tracker' | 'profile'

export const PAGES: { id: Page; label: string; icon: LucideIcon; ready: boolean }[] = [
  { id: 'today', label: 'Today', icon: LayoutDashboard, ready: true },
  { id: 'jobs', label: 'Jobs', icon: Briefcase, ready: true },
  { id: 'startups', label: 'Startups', icon: Rocket, ready: false },
  { id: 'programs', label: 'Programs', icon: Award, ready: false },
  { id: 'news', label: 'Tech news', icon: Newspaper, ready: false },
  { id: 'tracker', label: 'Tracker', icon: ListChecks, ready: false },
  { id: 'profile', label: 'Profile', icon: UserRound, ready: false },
]
