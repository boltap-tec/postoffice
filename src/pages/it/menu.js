// The IT Asset Desk menu. One place for the sidebar, the dashboard cards and the routes' titles.
// Each group replaces one tile of the old AppSheet home screen.
export const IT_GROUPS = [
  {
    key: 'assets', title: 'Assets', blurb: 'Register, find and move equipment', icon: 'box', tone: 'blue',
    items: [
      ['/it/assets/new', 'Add asset'],
      ['/it/assets', 'Asset register'],
      ['/it/stock', 'In stock / spares'],
      ['/it/transfers', 'Transfers'],
      ['/it/status-changes', 'Status changes'],
      ['/it/requirements', 'Office requirements'],
    ],
  },
  {
    key: 'service', title: 'Service & repair', blurb: 'Repairs, toner and reported issues', icon: 'wrench', tone: 'amber',
    items: [
      ['/it/services', 'Service entries'],
      ['/it/refills', 'Toner refills'],
      ['/it/issues', 'Technical issues'],
    ],
  },
  {
    key: 'health', title: 'Health checks', blurb: 'Aadhaar kits, network and updates', icon: 'pulse', tone: 'green',
    items: [
      ['/it/aadhaar', 'Aadhaar kit status'],
      ['/it/network', 'Network status'],
      ['/it/updates', 'Update tracker'],
    ],
  },
  {
    key: 'reports', title: 'Reports', blurb: 'Office, asset and product reports', icon: 'report', tone: 'violet',
    items: [
      ['/it/report/office', 'Office asset report'],
      ['/it/report/product', 'Product-wise report'],
      ['/it/report/cost', 'Service & refill cost'],
    ],
  },
  {
    key: 'map', title: 'Map & locations', blurb: 'Find offices on the ground', icon: 'map', tone: 'teal',
    items: [
      ['/map', 'Office map & route'],
    ],
  },
  {
    key: 'setup', title: 'Master setup', blurb: 'Lists the rest of the desk uses', icon: 'sliders', tone: 'grey',
    items: [
      ['/offices', 'Offices'],
      ['/it/categories', 'Product categories'],
      ['/it/statuses', 'Status list'],
      ['/it/import', 'Import from AppSheet'],
    ],
  },
]

// Screens that only add or change data: hidden for View-only users.
export const EDIT_ONLY = ['/it/assets/new', '/it/import', '/it/services?new=1', '/it/transfers?new=1']

export const QUICK_ACTIONS = [
  ['/it/assets/new', 'Add asset', 'plus', 'blue'],
  ['/it/assets', 'Find an asset', 'search', 'blue'],
  ['/it/services?new=1', 'Log a service', 'wrench', 'amber'],
  ['/it/transfers?new=1', 'Transfer asset', 'swap', 'teal'],
  ['/it/aadhaar', 'Aadhaar kit check', 'pulse', 'green'],
]
