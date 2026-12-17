import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabase'
import { fetchAll } from '../../utils'

export const VENDOR_TYPES = ['Local_Vendor', 'Gem', 'Other']
export const ITEM_CATEGORIES = ['Other', 'Warranty_Category', 'Weighing_Scale_Category', 'Cash_Chest']

// Loads the master lists a stock screen needs, as arrays + id maps.
export function useLookups(divisionId, want = ['items', 'vendors', 'accounts', 'offices']) {
  const [data, setData] = useState({ items: [], vendors: [], accounts: [], offices: [], loaded: false })
  const key = want.join(',')
  const reload = useCallback(async () => {
    if (!divisionId) return
    const q = {
      items: () => supabase.from('stock_items').select('id, item_code, name, description, unit_type, category, warranty_period, license_renewal_period, instructions, remarks').eq('division_id', divisionId).order('name'),
      vendors: () => supabase.from('stock_vendors').select('id, vendor_code, name, vendor_type').eq('division_id', divisionId).order('name'),
      accounts: () => supabase.from('stock_account_codes').select('id, code, name').eq('division_id', divisionId).order('code'),
      offices: () => supabase.from('offices').select('id, office_id, office_name, office_type, office_pincode, office_address, sub_office_name, sub_division, head_office_name, office_incharge_designation, active').eq('division_id', divisionId).order('office_name'),
    }
    const out = {}
    await Promise.all(want.map(async (k) => { out[k] = await fetchAll(q[k]) }))
    setData({ ...out, loaded: true })
  }, [divisionId, key])
  useEffect(() => { reload() }, [reload])
  const byId = (k) => Object.fromEntries((data[k] || []).map((r) => [r.id, r]))
  return { ...data, reload, byId }
}
