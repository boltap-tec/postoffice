import { Link } from 'react-router-dom'
import StockShell from './StockShell'
import Icon from '../../components/Icon'
import { useCanEdit } from '../../auth'

const GROUPS = [
  { title: 'Purchase', tone: 'tone-blue', links: [['vendors', 'Vendor', 'truck'], ['items', 'Item Details', 'tag'], ['purchases', 'Stock Purchase', 'cart'], ['accounts', 'Account Code Details', 'rupee']] },
  { title: 'Sales', tone: 'tone-green', links: [['indents', 'Sale Indent', 'report'], ['ack', 'Acknowledgement Status', 'check']] },
  { title: 'Inventory', tone: 'tone-teal', links: [['main', 'Main Stock', 'layers']] },
  { title: 'Reports', tone: 'tone-violet', links: [['invoice', 'Sale Invoice Report', 'report'], ['purchase-report', 'Purchase Report', 'chart']] },
  { title: 'Setup', tone: 'tone-amber', links: [['/offices', 'Office Details', 'office'], ['import', 'Import from Excel', 'upload']] },
]

export default function StockHome() {
  const canEdit = useCanEdit()
  return (
    <StockShell>
      {() => (
        <>
          {GROUPS.map((g) => (
            <div key={g.title} style={{ marginBottom: 6 }}>
              <div className="section-title">{g.title}</div>
              <div className="tiles">
                {g.links.filter(([to]) => canEdit || to !== 'import').map(([to, label, icon]) => (
                  <Link key={to} to={to.startsWith('/') ? to : `/stock/${to}`} className={`tile compact ${g.tone}`}>
                    <span className="icon-badge"><Icon name={icon} size={20} /></span>
                    <div className="tile-title">{label}</div>
                    <Icon name="arrow" size={18} className="tile-go" />
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </StockShell>
  )
}
