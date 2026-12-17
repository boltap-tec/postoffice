import StockShell from './StockShell'
import CrudTable from '../../components/CrudTable'
import { VENDOR_TYPES } from './lookups'

export default function Vendors() {
  return (
    <StockShell title="Vendor">
      {(divisionId) => (
        <CrudTable table="stock_vendors" divisionId={divisionId} exportName="Vendor" order={[['name']]}
          searchKeys={['vendor_code', 'name', 'address', 'pincode', 'vendor_type']}
          newRow={{ vendor_type: 'Local_Vendor' }}
          columns={[
            { key: 'vendor_code', label: 'Vendor_ID', required: true, help: 'e.g. Gowtham Stores_V1' },
            { key: 'name', label: 'Vendor_Name', required: true },
            { key: 'address', label: 'Vendor_Address' },
            { key: 'pincode', label: 'Vendor_Pincode' },
            { key: 'mobile', label: 'Vendor_Mobile', render: (r) => r.mobile && <a href={`tel:${r.mobile}`}>{r.mobile}</a> },
            { key: 'vendor_type', label: 'Vendor_Type', type: 'select', options: VENDOR_TYPES.map((v) => ({ value: v, label: v })) },
          ]} />
      )}
    </StockShell>
  )
}
