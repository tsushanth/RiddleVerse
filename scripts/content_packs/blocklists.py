"""Word lists for the offensive-word check. English mirrors WordBlocklist in WordPuzzleWordLists.kt (plus a few more); the other
languages are short lists of unambiguous slurs and vulgar words written for this check. Matching is on whole tokens after folding,
so an innocent word that merely contains a listed string is not flagged. Not a complete list: the manual read of every item
(see the spot-check table in the report) is the second layer."""
from content_norm import fold

EN = """ass arse arses asshole bastard bitch bitches bitchy blowjob boob boobs bollocks bugger butt buttocks clit cock cocks coon crap crappy
cum cums cunt cunts damn dick dicks dildo dyke fag faggot fags fuck fucks fucker fucked fucking gook handjob hell hoe hoes homo horny
jerk jism jizz kike kinky knob lesbo lust milf nazi negro nigga nigger nude nuded orgy paki penis piss pissed porn porno prick pubic
pussy queer rape raped rapes rapist rectum retard schlong scrotum semen sex sexy shag shit shits shitty skank slut sluts smut spic
tits titty twat vagina vulva wank wanker whore whores wop xxx anal anus arsehole bimbo bondage bukkake dago douche fetish gay gays
genital genitals gigolo hooker incest molest nipple nipples nympho pedo pervert phallus pornos prostitute rimjob sodomy turd turds
urinal wetback stupid idiot moron dumb crap kill murder suicide die dead death drunk drug drugs weed cocaine heroin gun guns bomb
terrorist""".split()

FR = """merde putain pute salope connard connasse con conne encule enculer foutre bite couille couilles chatte nique niquer bordel pd pede
tapette negre bougnoule youpin branleur cul chier salaud enfoire batard sexe baiser pisse pisser nichons seins zob fion cocu gouine
tarlouze suicide tuer meurtre mort drogue bombe""".split()

AR = """كس عرص شرموطة قحبة زب نيك منيوك خرا زاني لعنة انتحار قتل مخدرات""".split()

FA = """کیر کص کون جنده کسکش گاییدن گایید مادرجنده حرامزاده پفیوز خودکشی قتل""".split()

LISTS = {"en": EN, "fr": FR, "ar": AR, "fa": FA}


def blocked_tokens(lang: str):
    words = set(fold(w) for w in EN) | set(fold(w) for w in LISTS.get(lang, []))
    return words
