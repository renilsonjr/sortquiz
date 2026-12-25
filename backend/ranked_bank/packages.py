"""Questions about the package itself: the small sort and the damaged box.

Owner rules, 2026-12-11 (#623, #624), from Season 2 on:

* a box up to 16 x 16 x 7 inches *and* up to 8 lb is small sort: GREY,
  whatever its ZIP and service. Over any one limit, its ZIP decides;
* a bag with no label, or with mixed packages inside, is small sort too;
* a damaged box goes in a blue tote and onto BLUE, before every other rule.

They are kept out of the reviewed route bank on purpose. Everything else
that reads that bank -- tie-breaks, Versus, chart progress, the group
report -- is about the chart, and these are not on it.
"""
from dataclasses import asdict, dataclass
import hashlib
from random import Random, SystemRandom

from .display import displayed_routing_code
from .identity import canonical_json_digest
from .models import CopyText, LocalizedCopy

SMALL_SORT_BELT = 'GREY'
DAMAGED_BELT = 'BLUE'
MAX_INCHES = (16, 16, 7)
MAX_POUNDS = 8

_PROMPT = ('Which belt does this go to?', '¿A qué color va?')


@dataclass(frozen=True, slots=True)
class LabelRoute:
    """What the box's own label says, and the belt that ZIP goes to."""
    service: str
    region_label: str
    routing_code: str
    belt: str


@dataclass(frozen=True, slots=True)
class PackageQuestion:
    canonical_id: str
    kind: str  # 'box', 'bag' or 'damaged': what is drawn, never the answer
    correct_belt: str
    text: LocalizedCopy
    inches: tuple[int, int, int] | None = None
    pounds: int | None = None
    bag: str | None = None  # 'no_label' or 'mixed'
    # Set when the label decides the answer. Without one the label is drawn
    # from the route bank for each attempt: it must be there, and not matter.
    route: LabelRoute | None = None
    difficulty: str = 'Easy'

    def shown(self) -> dict:
        """What the page draws. Says nothing about the answer."""
        if self.kind == 'box':
            return {'kind': 'box', 'inches': list(self.inches), 'pounds': self.pounds}
        if self.kind == 'bag':
            return {'kind': 'bag', 'bag': self.bag}
        return {'kind': self.kind}


def is_small_sort(inches, pounds) -> bool:
    sides = sorted(inches, reverse=True)
    return pounds <= MAX_POUNDS and all(
        side <= limit for side, limit in zip(sides, MAX_INCHES, strict=True)
    )


def _copy(en: str, es: str) -> LocalizedCopy:
    return LocalizedCopy(CopyText(_PROMPT[0], en), CopyText(_PROMPT[1], es))


def _size(inches) -> str:
    return ' x '.join(str(side) for side in inches)


def _small_box(inches, pounds) -> PackageQuestion:
    return PackageQuestion(
        f"pkg-small-{'x'.join(map(str, inches))}-{pounds}lb", 'box', SMALL_SORT_BELT,
        _copy(
            'Up to 16 x 16 x 7 inches and up to 8 lb is small sort: GREY, whatever the ZIP says.',
            'Hasta 16 x 16 x 7 pulgadas y hasta 8 lb es small sort: GREY, sin importar el código postal.',
        ),
        inches=inches, pounds=pounds,
    )


def _near_miss(inches, pounds, route) -> PackageQuestion:
    if pounds > MAX_POUNDS:
        en, es = f'{pounds} lb is over the 8 lb limit', f'{pounds} lb pasa del límite de 8 lb'
    else:
        en = f'{_size(inches)} is over the 16 x 16 x 7 inch limit'
        es = f'{_size(inches)} pasa del límite de 16 x 16 x 7 pulgadas'
    return PackageQuestion(
        f"pkg-over-{'x'.join(map(str, inches))}-{pounds}lb", 'box', route.belt,
        _copy(
            f'{en}, so it is not small sort. The ZIP decides: {route.region_label}'
            f' {route.routing_code} on Ground goes to {route.belt}.',
            f'{es}, así que no es small sort. Decide el código postal: {route.region_label}'
            f' {route.routing_code} en Terrestre va a {route.belt}.',
        ),
        inches=inches, pounds=pounds, route=route,
    )


SMALL_BOXES = tuple(_small_box(inches, pounds) for inches, pounds in (
    ((16, 16, 7), 8), ((16, 12, 5), 6), ((14, 10, 7), 2), ((12, 12, 6), 8),
    ((12, 9, 4), 3), ((10, 8, 6), 5), ((15, 11, 3), 4), ((9, 6, 3), 1),
))

# Just over one limit: without these, seeing a size would be the answer.
NEAR_MISSES = tuple(_near_miss(*spec) for spec in (
    ((12, 9, 5), 9, LabelRoute('GND', 'CA', '910', 'RED')),
    ((14, 12, 6), 10, LabelRoute('GND', 'FL', '331', 'PINK')),
    ((10, 8, 6), 12, LabelRoute('GND', 'PA', '155', 'GREEN')),
    ((18, 10, 5), 4, LabelRoute('GND', 'GA', '303', 'BLUE')),
    ((16, 14, 8), 6, LabelRoute('GND', 'TX', '760', 'BLACK')),
    ((20, 12, 6), 7, LabelRoute('GND', 'OH', '440', 'ORANGE')),
))

BAGS = tuple(
    PackageQuestion(
        f'pkg-bag-{bag}', 'bag', SMALL_SORT_BELT,
        _copy(
            'A bag with no label, or with mixed packages inside, is small sort: GREY.',
            'Una bolsa sin etiqueta, o con paquetes variados adentro, es small sort: GREY.',
        ),
        bag=bag,
    )
    for bag in ('no_label', 'mixed')
)

DAMAGED = PackageQuestion(
    'pkg-damaged', 'damaged', DAMAGED_BELT,
    _copy(
        'A damaged box goes in a blue tote and onto BLUE, whatever the label says.',
        'Una caja dañada va en un tote azul y a la banda BLUE, sin importar la etiqueta.',
    ),
)

ALL = (*SMALL_BOXES, *NEAR_MISSES, *BAGS, DAMAGED)


def draw(rng: Random | None = None, *, closed=frozenset()) -> PackageQuestion:
    """The one package question of a quiz: damaged or small sort, evenly.

    A small sort question is a small box, a near miss or a bag. ``closed``
    names the questions a temporary chart change takes out for now.
    """
    generator = SystemRandom() if rng is None else rng
    if generator.random() < 0.5:
        return DAMAGED
    near_misses = tuple(q for q in NEAR_MISSES if q.canonical_id not in closed)
    return generator.choice(generator.choice(
        tuple(group for group in (SMALL_BOXES, near_misses, BAGS) if group)
    ))


def find(bank_key: str, content_sha256: str) -> PackageQuestion | None:
    """The package question stored under this key and content, if it is one."""
    for question in ALL:
        if question.canonical_id == bank_key and content_digest(question) == content_sha256:
            return question
    return None


def content_digest(question: PackageQuestion) -> str:
    return canonical_json_digest(asdict(question))


def label_route(question: PackageQuestion, bank, *, attempt_id, seq) -> LabelRoute | None:
    """What the label reads in this attempt; None for a bag, which has no ZIP
    label of its own (a hub bag carries its own words, in `shown`).

    Seeded by the attempt and the position, so a reload reads the same.
    Never a ZIP that happens to go to the answer's own belt: a damaged box
    headed for BLUE anyway would teach nothing.
    """
    if question.kind in ('bag', 'hub_bag'):
        return None
    if question.route is not None:
        return question.route
    rng = Random(int.from_bytes(
        hashlib.sha256(f'package:{attempt_id}:{seq}'.encode()).digest()[:8], 'big'
    ))
    routes = [
        q for q in bank.questions
        if q.context.mode == 'ordinary'
        and q.rule.kind != 'named_destination'
        and q.correct_belt != question.correct_belt
    ]
    route = rng.choice(routes)
    return LabelRoute(
        route.context.service, route.presentation.region_label,
        displayed_routing_code(route, rng=rng), route.correct_belt,
    )


def draw_options(question, belts, route: LabelRoute | None, rng) -> list[str]:
    """Four belts, the right one among them. The belt the label points to and
    GREY are always offered: they are the two mistakes worth making."""
    options = {question.correct_belt, SMALL_SORT_BELT}
    if route is not None:
        options.add(route.belt)
    others = [belt for belt in belts if belt not in options]
    options |= set(rng.sample(others, min(len(others), 4 - len(options))))
    result = sorted(options)
    rng.shuffle(result)
    return result
