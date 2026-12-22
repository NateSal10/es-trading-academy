import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// Without these the app can't sign anyone in. App.jsx checks for null and says so, because
// createClient would otherwise throw and leave a blank page.
export const supabase = url && key ? createClient(url, key) : null
