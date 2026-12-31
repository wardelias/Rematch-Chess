/** chess.com's opening links drop apostrophes, hyphens and accents. */
const REPAIRS: [RegExp, string][] = [
  [/\b(King|Queen|Bishop|Bird|Petrov|Alekhine|Owen|Larsen|Anderssen|Santasiere)s\b/g, '$1\'s'],
  [/\bVan ?t Kruijs\b/g, 'Van \'t Kruijs'],
  [/\bCaro Kann\b/g, 'Caro-Kann'],
  [/\b(Nimzo|Bogo|Semi|Smith|Blackmar|Mieses|Botvinnik|Zukertort|Nimzowitsch|Pseudo|Anti|Neo) (Indian|Larsen|Slav|Tarrasch|Morra|Diemer|Kotrc|Carls|Chigorin|Trompowsky|Grunfeld|Catalan)\b/g, '$1-$2'],
  [/\bReti\b/g, 'Réti'],
  [/\bGrunfeld\b/g, 'Grünfeld'],
  // `Queen's Gambit Declined` is one opening, with or without a variation after it.
  [/\bGambit: (Declined|Accepted)\b/g, 'Gambit $1'],
]

const FAMILY = /^(.+?\b(?:Opening|Defense|Countergambit|Gambit(?: Declined| Accepted|(?! Declined$| Accepted$))|Game|System|Attack|Indian))\b:? (.+)$/

/** `Caro Kann Defense Advance Botvinnik Carls Defense` -> `Caro-Kann Defense: Advance Botvinnik-Carls Defense`. Safe to run twice. */
export function fixOpening(name: string): string {
  const fixed = REPAIRS.reduce((s, [from, to]) => s.replace(from, to), name.replace(/\.+$/, '').trim())
  const m = FAMILY.exec(fixed)
  return m ? `${m[1]}: ${m[2]}` : fixed
}

export const openingFamily = (name: string) => name.split(': ')[0]

/** The main branch inside an opening: `Advance Short Variation` and `Advance Van der Wiel Attack` are both `Advance`. */
export function openingBranch(name: string): string | null {
  const rest = name.split(': ')[1]
  if (!rest) return null
  const main = /^(Advance|Exchange|Classical|Main Line|Open|Closed|Accepted|Declined)\b/.exec(rest)
  if (main) return main[1]
  return /^(.+?) (?:Variation|Attack|Counterattack|System|Defense|Line|Gambit)\b/.exec(rest)?.[1] ?? rest
}

/** `Caro-Kann Defense` -> `Caro-Kann`, for tight spaces. */
export const shortOpening = (name: string) => openingFamily(name).replace(/ (Opening|Defense|Game)$/, '')
