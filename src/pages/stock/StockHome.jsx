import { Link } from 'react-router-dom'
import StockShell from './StockShell'

const GROUPS = [
  { title: 'Purchase', links: [['vendors', 'Vendor'], ['items', 'Item Details'], ['purchases', 'Stock Purchase'], ['accounts', 'Account Code Details']] },
  { title: 'Sales', links: [['indents', 'Sale Indent'], ['ack', 'Acknowledgement Status']] },
  { title: 'Inventory', links: [['main', 'Main Stock']] },
  { title: 'Reports', links: [['invoice', 'Sale Invoice Report'], ['purchase-report', 'Purchase Report']] },
  { title: 'Setup', links: [['/offices', 'Office Details'], ['import', 'Import from Excel']] },
]

export default function StockHome() {
  return (
    <StockShell>
      {() => (
        <>
          {GROUPS.map((g) => (
            <div key={g.title} style={{ marginBottom: 14 }}>
              <h3>{g.title}</h3>
              <div className="tiles">
                {g.links.map(([to, label]) => (
                  <Link key={to} to={to.startsWith('/') ? to : `/stock/${to}`} className="tile"><div className="tile-title">{label}</div></Link>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </StockShell>
  )
}
