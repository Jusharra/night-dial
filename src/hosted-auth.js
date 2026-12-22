export const supabaseUrl=import.meta.env.PUBLIC_SUPABASE_URL||'https://cfftjhiftudddynelabb.supabase.co'
export const supabaseKey=import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY||'sb_publishable_-z4dFe9NoDEzuMyuqDEmAg_Dai2YDdH'
export const minPasswordLength=12
export function validatePassword(password,confirm){
 if(typeof password!=='string'||password.length<minPasswordLength)throw Error('Use at least 12 characters.')
 if(password!==confirm)throw Error('Passwords do not match.')
}
