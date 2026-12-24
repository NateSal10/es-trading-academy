/** Say what actually went wrong with signing in or up, in words that help. */
export function explain(error, google = true) {
  const message = error?.message ?? ''
  const is = (code, pattern) => error?.code === code || pattern.test(message)
  const instead = google ? 'Continue with Google instead, or try again in an hour.' : 'Try again in an hour, or open this page in Safari or Chrome and continue with Google.'
  if (is('invalid_credentials', /invalid login credentials/i)) return 'That email and password don’t match.'
  if (is('email_not_confirmed', /email not confirmed/i)) return 'Confirm your email first, with the code we sent you.'
  if (is('otp_expired', /token has expired or is invalid/i)) return 'That code isn’t right, or it’s more than an hour old. Check it, or send a new one.'
  if (is('user_already_exists', /already registered/i)) return 'There’s already an account with that email. Try signing in.'
  if (is('same_password', /different from the old/i)) return 'Choose a password you haven’t used here before.'
  if (/known to be weak|pwned|leaked/i.test(message)) return 'That password has turned up in a data leak, so it’s easy to guess. Choose another.'
  if (is('weak_password', /password should/i)) return 'Choose a longer or less common password.'
  if (is('email_address_invalid', /email address .*invalid|validate email/i)) return 'That email address doesn’t look right. Check it and try again.'
  if (is('signup_disabled', /signups? not allowed|signups? (are|is) disabled/i)) return 'New accounts are closed for now. Please check back soon.'
  // The mail service has a limit of its own, or won't write to this address. Waiting a minute won't help.
  if (/email rate limit/i.test(message)) return `A lot of people are signing up, and we can’t send more email just now. ${instead}`
  if (is('email_address_not_authorized', /not authorized/i) || /error sending/i.test(message)) return `We couldn’t send an email to that address. ${instead}`
  if (/rate limit|too many|only request this after/i.test(message) || error?.status === 429) return 'Too many tries. Wait a minute, then try again.'
  // It answered, but something behind it is down, so the connection here isn't the problem.
  if (error?.status >= 500) return `The sign-in service is having trouble (error ${error.status}). Wait a minute, then try again.`
  if (/fetch|network/i.test(message) || error?.name === 'AuthRetryableFetchError') return 'Couldn’t reach the server. Check your connection and try again.'
  return message || 'That didn’t work. Try again.'
}
