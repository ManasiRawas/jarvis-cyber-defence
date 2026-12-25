// Tests blocks on a copy of the company, off the main thread so the city keeps moving.
import { Brain } from '../../sim/brain.ts'; import { plans } from '../../sim/brain.ts'; import { rng } from '../../sim/net.ts'
import weights from '../../data/brain.json'
const b = new Brain(weights as any)
onmessage = e => { const { id, st, net, iso, cut, bel, guess, seed, count } = e.data; postMessage({ id, plans: plans(b, st, net, iso, cut, bel, () => rng(seed), guess, count) }) }
