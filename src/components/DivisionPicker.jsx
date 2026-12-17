export default function DivisionPicker({ ctx, allowAll = false }) {
  const { divisionId, setDivisionId, divisions, canPick, division } = ctx
  if (!canPick) return <div className="field"><label>Division</label><div className="static">{division?.name || '—'}</div></div>
  return (
    <div className="field">
      <label>Division</label>
      <select value={divisionId} onChange={(e) => setDivisionId(e.target.value)}>
        <option value="">{allowAll ? 'All divisions (overview)' : 'Select division…'}</option>
        {divisions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </div>
  )
}
