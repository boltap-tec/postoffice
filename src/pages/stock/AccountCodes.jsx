import StockShell from './StockShell'
import CrudTable from '../../components/CrudTable'

export default function AccountCodes() {
  return (
    <StockShell title="Account Code Details">
      {(divisionId) => (
        <CrudTable table="stock_account_codes" divisionId={divisionId} exportName="Account_Code_Details" order={[['code']]}
          searchKeys={['code', 'name', 'description']}
          columns={[
            { key: 'code', label: 'Account_Code', required: true },
            { key: 'name', label: 'Account_Code_Name' },
            { key: 'description', label: 'Description' },
          ]} />
      )}
    </StockShell>
  )
}
