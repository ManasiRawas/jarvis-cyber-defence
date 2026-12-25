import type { Move } from '../../sim/attack.ts'
export const DO: Record<Move, { verb: string; past: string; name: string; id: string; tip: string }> = {
  scan: { verb: 'Scan', past: 'scanned', name: 'Reconnaissance', id: 'TA0043', tip: 'Look for an open door from outside' },
  breakin: { verb: 'Break in at', past: 'broke in at', name: 'Initial access', id: 'TA0001', tip: 'Get a first foothold' },
  password: { verb: 'Steal passwords at', past: 'stole passwords at', name: 'Credential access', id: 'TA0006', tip: 'Makes the protected computers easier to reach' },
  look: { verb: 'Look around from', past: 'looked around from', name: 'Discovery', id: 'TA0007', tip: 'See what is nearby' },
  move: { verb: 'Spread to', past: 'spread to', name: 'Lateral movement', id: 'TA0008', tip: 'Take over the next computer' },
  callhome: { verb: 'Call home from', past: 'called home from', name: 'Command and control', id: 'TA0011', tip: 'Open a secret line to the outside' },
  collect: { verb: 'Gather data at', past: 'gathered data at', name: 'Collection', id: 'TA0009', tip: 'Copy what is worth taking' },
  steal: { verb: 'Send data out from', past: 'sent data out from', name: 'Exfiltration', id: 'TA0010', tip: 'Take the copied data away' },
  damage: { verb: 'Lock the files at', past: 'locked the files at', name: 'Impact', id: 'TA0040', tip: 'Make the data unusable' },
}
export const SIGNAL: [string, string][] = [['outside connection attempts', ''], ['half-open connections', ''], ['failed logins', ''], ['computers contacted', ''], ['different doors tried', ''], ['remote-control sessions opened', ''], ['remote-control sessions received', ''], ['MB received', ''], ['MB sent inside the company', ''], ['MB sent to the internet', ''], ['calls outside at a steady beat', 'beat'], ['new outside addresses', ''], ['refused connections', ''], ['login-ticket requests', ''], ['files rewritten', '']]
export const KIND: Record<string, string> = { web: 'Public website', gateway: 'Way in for staff', desk: 'Staff computers', app: 'Business system', files: 'Files', identity: 'Logins', admin: 'IT control room', data: 'Precious data', backup: 'Backups' }
export const pct = (p: number) => p < .01 ? 'under 1%' : p > .99 ? 'over 99%' : Math.round(p * 100) + '%'
