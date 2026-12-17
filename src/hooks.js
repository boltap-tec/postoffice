import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'

export function useDivisions() {
  const [divisions, setDivisions] = useState([])
  const [loading, setLoading] = useState(true)
  const reload = async () => {
    const { data } = await supabase.from('divisions').select('id, name, slug').order('name')
    setDivisions(data || [])
    setLoading(false)
  }
  useEffect(() => { reload() }, [])
  return { divisions, loading, reload }
}

// Admins are locked to their own division; superadmin can pick any (remembered).
export function useActiveDivision() {
  const { profile, isSuper } = useAuth()
  const { divisions } = useDivisions()
  const [picked, setPicked] = useState(() => localStorage.getItem('po.division') || '')

  const divisionId = isSuper ? picked : profile?.division_id || ''
  const setDivisionId = (id) => {
    setPicked(id)
    localStorage.setItem('po.division', id)
  }
  useEffect(() => {
    if (isSuper && divisions.length && picked && !divisions.find((d) => d.id === picked)) setDivisionId('')
  }, [isSuper, divisions, picked])

  const division = divisions.find((d) => d.id === divisionId) || null
  return { divisionId, setDivisionId, division, divisions, canPick: isSuper }
}
