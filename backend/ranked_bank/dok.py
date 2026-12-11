"""DOK, safety and sort methods: questions answered in words (#618).

Written from the owner's notes of 2026-12-11 and from nothing else. They are
the bonus question of a quiz (#619) and the whole of a promotion (#620), and
never a tie-break, a duel or Practice. docs/season-2/dok-questions.md is the
copy the owner reads; a test holds the two together.

The belts of a quiz are stored as its options, sixteen letters at most, so
each answer here goes by a short id made from its words. The right one is
always listed first below, and the ids say nothing about which that is.
"""
from dataclasses import asdict, dataclass
import hashlib
from random import Random, SystemRandom

from .identity import canonical_json_digest

# How every stored question of this bank is told from the others.
KEY_PREFIX = 'dok-'

# (id, English question, Spanish question, four (English, Spanish) answers)
_SORT = (
    ('s1', 'How should you stand at the belt or slide?',
     '¿Cómo debes pararte frente a la banda o la rampa?', (
        ('At a 30- to 45-degree angle to it', 'En un ángulo de 30 a 45 grados'),
        ('Facing it straight on', 'De frente'),
        ('With your back to it', 'De espaldas'),
        ('At a 90-degree angle to it', 'En un ángulo de 90 grados'),
    )),
    ('s2', 'What do you do before you start sorting?',
     '¿Qué haces antes de empezar a clasificar?', (
        ('Check the sort chart and move to your assigned zone', 'Revisar la tabla del sort e ir a tu zona asignada'),
        ('Wait for the first jam', 'Esperar el primer atasco'),
        ('Pick any open spot on the belt', 'Elegir cualquier lugar libre en la banda'),
        ('Pull the heaviest packages first', 'Sacar primero los paquetes más pesados'),
    )),
    ('s3', 'When should you read a label?',
     '¿Cuándo debes leer la etiqueta?', (
        ('Early, without repositioning the package when possible', 'Temprano, sin reacomodar el paquete si es posible'),
        ('After you lift the package', 'Después de levantar el paquete'),
        ('Only after turning the label toward you', 'Solo después de girar la etiqueta hacia ti'),
        ('Once the package is on its belt', 'Cuando el paquete ya está en su banda'),
    )),
    ('s4', 'Two packages are coming, one near and one far. Which do you select first?',
     'Vienen dos paquetes, uno cerca y otro lejos. ¿Cuál tomas primero?', (
        ('The nearer one', 'El más cercano'),
        ('The farther one', 'El más lejano'),
        ('The lighter one', 'El más liviano'),
        ('Whichever has the bigger label', 'El que tenga la etiqueta más grande'),
    )),
    ('s5', 'Two packages are just as near, one large and one small. Which do you select first?',
     'Dos paquetes están igual de cerca, uno grande y uno pequeño. ¿Cuál tomas primero?', (
        ('The larger one', 'El más grande'),
        ('The smaller one', 'El más pequeño'),
        ('Either one, it makes no difference', 'Cualquiera, da lo mismo'),
        ('The one with the lower ZIP', 'El del código postal más bajo'),
    )),
    ('s6', 'What should you do while you sort the current package?',
     '¿Qué debes hacer mientras clasificas el paquete actual?', (
        ('Read the next package', 'Leer el siguiente paquete'),
        ('Look at the clock', 'Mirar el reloj'),
        ('Count the packages left', 'Contar los paquetes que faltan'),
        ('Turn your back to the belt', 'Dar la espalda a la banda'),
    )),
    ('s7', 'How long do you keep hand contact with a package?',
     '¿Hasta cuándo mantienes la mano en el paquete?', (
        ('Until it lands on its next surface', 'Hasta que toca la siguiente superficie'),
        ('Until it leaves the first belt', 'Hasta que sale de la primera banda'),
        ('Until you read its label', 'Hasta que lees su etiqueta'),
        ('Until it is halfway there', 'Hasta la mitad del camino'),
    )),
    ('s8', 'A package falls off the belt. What do you do?',
     'Un paquete se cae de la banda. ¿Qué haces?', (
        ('Pick it up', 'Recogerlo'),
        ('Leave it for the next sort', 'Dejarlo para el siguiente sort'),
        ('Push it under the belt with your foot', 'Empujarlo con el pie debajo de la banda'),
        ('Wait for a driver to find it', 'Esperar a que lo encuentre un chofer'),
    )),
    ('s9', 'Which of these must be separated from the normal flow?',
     '¿Cuál de estos se debe separar del flujo normal?', (
        ('A non-conveyable package', 'Un paquete no transportable en banda'),
        ('A package going to another state', 'Un paquete que va a otro estado'),
        ('A package going to Texas', 'Un paquete que va a Texas'),
        ('A Ground package', 'Un paquete Ground'),
    )),
    ('s10', 'Which list names only packages you separate?',
     '¿Qué lista nombra solo paquetes que se separan?', (
        ('Non-conveyables, irregs and smalls', 'No transportables, irregulares y pequeños (smalls)'),
        ('Ground, 2nd Day and Next Day', 'Ground, 2nd Day y Next Day'),
        ('Heavy, light and medium', 'Pesados, livianos y medianos'),
        ('Local, state and national', 'Locales, estatales y nacionales'),
    )),
    ('s11', 'What is the best thing to do about fall-offs?',
     '¿Qué es lo mejor que puedes hacer con los paquetes que se caen?', (
        ('Prevent them, and pick up the ones that happen', 'Evitar que se caigan y recoger los que se caen'),
        ('Pick them up only at the end of the sort', 'Recogerlos solo al final del sort'),
        ('Report them and keep walking', 'Avisar y seguir caminando'),
        ('Leave them if the belt is busy', 'Dejarlos si la banda está llena'),
    )),
    ('s12', 'You do not know which zone is yours today. What tells you?',
     'No sabes cuál es tu zona hoy. ¿Qué te lo dice?', (
        ('The sort guide or chart', 'La guía o tabla del sort'),
        ('The color of your vest', 'El color de tu chaleco'),
        ('The size of the first package', 'El tamaño del primer paquete'),
        ('The number on the trailer', 'El número del tráiler'),
    )),
)

_DOK = (
    ('d1', 'Which procedure does operations use to clear a jam?',
     '¿Qué procedimiento usa operaciones para quitar un atasco?', (
        ('Conveyor securing', 'Asegurar la banda (conveyor securing)'),
        ('Lockout', 'Bloqueo (lockout)'),
        ('Yard control', 'Control del patio (yard control)'),
        ('Facility inspection', 'Inspección del edificio'),
    )),
    ('d2', 'You see a package leaking, fuming or smoking. What do you do?',
     'Ves un paquete que gotea, echa vapores o humo. ¿Qué haces?', (
        ('Call the supervisor, leave the area and do not touch it', 'Llamar al supervisor, salir del área y no tocarlo'),
        ('Pick it up and set it aside', 'Levantarlo y ponerlo a un lado'),
        ('Wipe it and put it back on the belt', 'Limpiarlo y devolverlo a la banda'),
        ('Keep sorting and tell someone at the end', 'Seguir clasificando y avisar al final'),
    )),
    ('d3', 'The belt is secured. Who can unsecure it?',
     'La banda está asegurada. ¿Quién puede quitarle el seguro?', (
        ('The person who secured it', 'La persona que la aseguró'),
        ('Anyone, once the jam is clear', 'Cualquiera, cuando ya no hay atasco'),
        ('The next person who needs the belt', 'La siguiente persona que necesite la banda'),
        ('Whoever is closest to it', 'Quien esté más cerca'),
    )),
    ('d4', 'What are the 3 Ds?',
     '¿Qué son las 3 D?', (
        ('Designated walk path, designated walk entrance and designated break area', 'Camino peatonal, entrada peatonal y área de descanso designados'),
        ('Distance, direction and destination', 'Distancia, dirección y destino'),
        ('Damaged, delayed and dangerous packages', 'Paquetes dañados, demorados y peligrosos'),
        ('Detect, decide and do', 'Detectar, decidir y hacer'),
    )),
)

_SAFETY = (
    ('w1', 'Where is your Power Zone?',
     '¿Dónde está tu zona de fuerza (Power Zone)?', (
        ('Mid-thigh to armpits', 'De la mitad del muslo a las axilas'),
        ('Knees to ankles', 'De las rodillas a los tobillos'),
        ('Shoulders to above your head', 'De los hombros hasta arriba de la cabeza'),
        ('Floor to waist', 'Del piso a la cintura'),
    )),
    ('w2', 'How many keys to lifting and lowering are there?',
     '¿Cuántas claves hay para levantar y bajar?', (
        ('8', '8'),
        ('3', '3'),
        ('5', '5'),
        ('10', '10'),
    )),
    ('w3', 'How many keys to preventing slips and falls are there?',
     '¿Cuántas claves hay para evitar resbalones y caídas?', (
        ('5', '5'),
        ('3', '3'),
        ('8', '8'),
        ('10', '10'),
    )),
    ('w4', 'You need to turn while you hold a package. What do you do?',
     'Tienes que girar con un paquete en las manos. ¿Qué haces?', (
        ('Pivot your feet', 'Girar con los pies'),
        ('Twist your back', 'Torcer la espalda'),
        ('Lean to one side', 'Inclinarte hacia un lado'),
        ('Cross one leg over the other', 'Cruzar una pierna sobre la otra'),
    )),
    ('w5', 'How do you grip a package to lift it?',
     '¿De dónde agarras un paquete para levantarlo?', (
        ('By opposite corners', 'De las esquinas opuestas'),
        ('By the top edge with one hand', 'Del borde de arriba con una mano'),
        ('By the tape', 'De la cinta'),
        ('By both bottom corners on one side', 'De las dos esquinas de abajo de un mismo lado'),
    )),
    ('w6', 'How far apart should your feet be when you lift?',
     '¿Qué tan separados deben estar tus pies al levantar?', (
        ('Shoulder-width', 'Al ancho de los hombros'),
        ('Touching', 'Juntos'),
        ('As wide as you can', 'Lo más abiertos que puedas'),
        ('One step in front of the other only', 'Solo un paso delante del otro'),
    )),
    ('w7', 'How should you move on foot through the building?',
     '¿Cómo debes moverte a pie por el edificio?', (
        ('Walk briskly, never run', 'Caminar a paso ligero, nunca correr'),
        ('Run when the belt is full', 'Correr cuando la banda está llena'),
        ('Jog', 'Trotar'),
        ('Jump over the rollers', 'Saltar los rodillos'),
    )),
    ('w8', 'How many points of contact do you keep on stairs and equipment?',
     '¿Cuántos puntos de contacto mantienes en escaleras y equipos?', (
        ('3', '3'),
        ('1', '1'),
        ('2', '2'),
        ('None, if you are careful', 'Ninguno, si tienes cuidado'),
    )),
    ('w9', 'A heavy item has to move. Which is better?',
     'Hay que mover algo pesado. ¿Qué es mejor?', (
        ('Push it', 'Empujarlo'),
        ('Pull it', 'Jalarlo'),
        ('Twist it into place', 'Moverlo torciendo el cuerpo'),
        ('Carry it above your head', 'Cargarlo arriba de la cabeza'),
    )),
    ('w10', 'Which of these should you stay off?',
     '¿Dónde no debes pararte?', (
        ('Rollers, chutes and unsecured belts', 'En rodillos, rampas y bandas sin asegurar'),
        ('Marked walkways', 'En pasillos marcados'),
        ('Stairs', 'En las escaleras'),
        ('Clear exits', 'En salidas despejadas'),
    )),
    ('w11', 'What do you do before you lift a package?',
     '¿Qué haces antes de levantar un paquete?', (
        ('Test its weight and shift', 'Probar su peso y si se mueve por dentro'),
        ('Guess its weight from its size', 'Adivinar su peso por el tamaño'),
        ('Lift it fast to save time', 'Levantarlo rápido para ahorrar tiempo'),
        ('Read it aloud', 'Leerlo en voz alta'),
    )),
    ('w12', 'Which of these is part of Plan for the Unexpected?',
     '¿Cuál es parte de planear para lo inesperado (Plan for the Unexpected)?', (
        ('Know where the emergency equipment is', 'Saber dónde está el equipo de emergencia'),
        ('Keep boxes in the exits for later', 'Dejar cajas en las salidas para después'),
        ('Try a new routine every day', 'Probar una rutina nueva cada día'),
        ('Pick up sharp items quickly', 'Levantar rápido los objetos filosos'),
    )),
    ('w13', 'Which of these is part of a good job setup?',
     '¿Cuál es parte de una buena preparación del trabajo?', (
        ('Proper gear and footwear, water, and a ready work area', 'Equipo y calzado correctos, agua y el área lista'),
        ('Starting before you reach your area', 'Empezar antes de llegar a tu área'),
        ('Saving your water for after the sort', 'Guardar el agua para después del sort'),
        ('Clearing your area only at the end', 'Ordenar tu área solo al final'),
    )),
    ('w14', 'Where should you walk around moving vehicles and conveyors?',
     '¿Por dónde caminas cerca de vehículos y bandas en movimiento?', (
        ('On the walkways', 'Por los pasillos peatonales'),
        ('Between two moving belts', 'Entre dos bandas en movimiento'),
        ('Behind a vehicle that is backing up', 'Detrás de un vehículo en reversa'),
        ('Over the rollers', 'Por encima de los rodillos'),
    )),
    ('w15', 'How should you lift a package?',
     '¿Cómo debes levantar un paquete?', (
        ('With a smooth, steady lift', 'Con un movimiento suave y constante'),
        ('With one fast jerk', 'Con un tirón rápido'),
        ('With your arms straight out', 'Con los brazos estirados'),
        ('While you twist', 'Mientras giras el cuerpo'),
    )),
    ('w16', 'What do you do before you take a step?',
     '¿Qué haces antes de dar un paso?', (
        ('Look where you are stepping', 'Mirar dónde pisas'),
        ('Close your eyes for a second', 'Cerrar los ojos un segundo'),
        ('Speed up', 'Acelerar'),
        ('Let go of the handrail', 'Soltar el pasamanos'),
    )),
)


@dataclass(frozen=True, slots=True)
class Answer:
    id: str  # what the page sends back
    en: str
    es: str


@dataclass(frozen=True, slots=True)
class DokQuestion:
    canonical_id: str
    category: str  # 'sort', 'dok' or 'safety'
    en: str
    es: str
    answers: tuple[Answer, ...]  # the right one first
    # What question_versions stores, which knows only these three words. It
    # means nothing here: what one is worth depends on the attempt's mode
    # (scoring.DOK_POINTS), and it is told apart by its key.
    difficulty: str = 'Medium'

    @property
    def correct(self) -> Answer:
        return self.answers[0]

    # The engine grades every question by this name.
    @property
    def correct_belt(self) -> str:
        return self.correct.id


def is_dok(bank_key: str) -> bool:
    return bank_key.startswith(KEY_PREFIX)


def _question(category, key, en, es, answers) -> DokQuestion:
    canonical_id = KEY_PREFIX + key
    made = tuple(
        Answer(hashlib.sha256(f'{canonical_id}:{a_en}'.encode()).hexdigest()[:12], a_en, a_es)
        for a_en, a_es in answers
    )
    words = [en, es, *(text for a in made for text in (a.en, a.es))]
    if (
        len(made) != 4 or not all(text.strip() for text in words)
        or len({a.en for a in made}) != 4 or len({a.es for a in made}) != 4
    ):
        raise ValueError(f'{canonical_id} needs four different answers in both languages')
    return DokQuestion(canonical_id, category, en, es, made)


ALL = tuple(
    _question(category, *row)
    for category, rows in (('sort', _SORT), ('dok', _DOK), ('safety', _SAFETY))
    for row in rows
)

# A player at a cap can play nothing but a promotion, so one that could not
# be drawn would lock them out: the app does not start without its bank.
PROMOTION_QUESTIONS = 5
if len({q.canonical_id for q in ALL}) < PROMOTION_QUESTIONS:
    raise ValueError('the DOK bank is too small for a promotion')


def draw_promotion(rng: Random | None = None) -> list[DokQuestion]:
    """Five different questions, from anywhere in the bank."""
    return (SystemRandom() if rng is None else rng).sample(ALL, PROMOTION_QUESTIONS)


def draw_bonus(last_key: str | None = None, rng: Random | None = None) -> DokQuestion:
    """One question, never the one this player was asked last."""
    generator = SystemRandom() if rng is None else rng
    return generator.choice([q for q in ALL if q.canonical_id != last_key])


def draw_options(question: DokQuestion, rng: Random) -> list[str]:
    options = [answer.id for answer in question.answers]
    rng.shuffle(options)
    return options


def content_digest(question: DokQuestion) -> str:
    return canonical_json_digest(asdict(question))


def find(bank_key: str, content_sha256: str) -> DokQuestion | None:
    """The question stored under this key and content, if it is one."""
    for question in ALL:
        if question.canonical_id == bank_key and content_digest(question) == content_sha256:
            return question
    return None
