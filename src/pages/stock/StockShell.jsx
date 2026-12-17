import { Link } from 'react-router-dom'
import { useActiveDivision } from '../../hooks'
import DivisionPicker from '../../components/DivisionPicker'
import { useCanEdit } from '../../auth'

// Common frame for every Stock Branch screen: breadcrumb + division choice.
export default function StockShell({ title, actions, children }) {
  const ctx = useActiveDivision()
  const canEdit = useCanEdit()
  return (
    <>
      <div className="crumbs">
        <Link to="/">Home</Link><span>›</span>
        {title ? <><Link to="/stock">Stock Branch</Link><span>›</span><b>{title}</b></> : <b>Stock Branch</b>}
      </div>
      <div className="row between wrap gap" style={{ alignItems: 'flex-end', marginBottom: 12 }}>
        <DivisionPicker ctx={ctx} />
        <div className="row wrap gap">{!canEdit && <span className="pill ok" title="You can see this module but not change it">View only</span>}{ctx.divisionId && actions}</div>
      </div>
      {ctx.divisionId
        ? children(ctx.divisionId, ctx.division)
        : <p className="muted">{ctx.canPick ? 'Select a division.' : 'Your account has no division yet.'}</p>}
    </>
  )
}
