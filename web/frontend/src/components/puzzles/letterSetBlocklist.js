// Words Letter Set never accepts for points, even when they are in the dictionary or in the puzzle's own
// list: slurs, strong profanity and explicit sexual terms. Rejected silently as "Not a valid word".
//
// Deliberately an exact-match list (inflections spelled out). The shared word/lib/blocklist.js derives
// inflections by suffix, which also blocks innocent words (butter, spicy, spices, jerky, cocky), so it is
// not reused here. Mild everyday words (hell, damn, butt, hoe, jerk, lust, gay, nude) are allowed.

const BLOCKED = new Set((
  // slurs
  'nigger niggers nigga niggas negro negros faggot faggots fag fags dyke dykes kike kikes spic spics ' +
  'chink chinks gook gooks coon coons wop wops dago dagos paki pakis wetback wetbacks beaner beaners ' +
  'tranny trannies shemale raghead ragheads towelhead towelheads retard retards retarded honky honkies ' +
  'japs spaz spazzes lesbo lesbos homo homos queers queer ' +
  // strong profanity
  'fuck fucks fucked fucker fuckers fucking motherfucker motherfuckers shit shits shitty shite bullshit ' +
  'bitch bitches bitching bitchy bastard bastards cunt cunts twat twats prick pricks dick dicks dickhead ' +
  'cock cocks cocksucker wank wanks wanker wankers wanking bollocks bugger buggers arse arses arsehole ' +
  'arseholes asshole assholes ass asses piss pissed pisses pissing slut sluts slutty whore whores skank ' +
  'skanks skanky crap craps crappy douche douches turd turds tosser tossers minge ' +
  // explicit sexual and anatomical vulgarity
  'porn porns porno pornos sex sexes sexed sexing sexy anal anus penis penises vagina vaginas vulva ' +
  'dildo dildos dildoes blowjob blowjobs handjob handjobs rimjob boob boobs tits titty nipple nipples ' +
  'orgy orgies cum cums semen horny kinky rape raped rapes raping rapist rapists incest molest molested ' +
  'molester molesters molesting pedo pedos pervert perverts perverted nazi nazis scrotum rectum genital ' +
  'genitals urinal urinals smut bimbo bimbos hooker hookers prostitute prostitutes nympho nymphos ' +
  'sodomy fetish fetishes bondage gigolo jizz clit clits milf'
).split(' ').filter(Boolean))

export function isBlockedLetterSetWord(word) {
  return BLOCKED.has(String(word).toLowerCase())
}

export const BLOCKED_COUNT = BLOCKED.size
