import StockShell from './StockShell'
import CrudTable from '../../components/CrudTable'
import { ITEM_CATEGORIES } from './lookups'

export default function Items() {
  return (
    <StockShell title="Item Details">
      {(divisionId) => (
        <CrudTable table="stock_items" divisionId={divisionId} exportName="Item_Details" order={[['name']]}
          searchKeys={['item_code', 'name', 'description', 'category']}
          newRow={{ category: 'Other' }}
          columns={[
            { key: 'item_code', label: 'Item_ID', required: true, help: 'e.g. A4_I1' },
            { key: 'name', label: 'Item_Name', required: true },
            { key: 'description', label: 'Item_Descriptions' },
            { key: 'unit_type', label: 'Unit_Type', help: 'Bundle / Qty / Number…' },
            { key: 'remarks', label: 'Remarks' },
            { key: 'category', label: 'Category', type: 'select', options: ITEM_CATEGORIES.map((v) => ({ value: v, label: v })) },
            { key: 'warranty_period', label: 'Warranty_Period' },
            { key: 'license_renewal_period', label: 'License_Renewal_Period' },
            { key: 'instructions', label: 'Invoice instructions (Line1, Line2… one per line)', type: 'textarea',
              render: (r) => <span className="clip">{r.instructions.split('\n')[0]}</span>,
              help: 'Printed at the bottom of the invoice for this item.' },
          ]} />
      )}
    </StockShell>
  )
}
