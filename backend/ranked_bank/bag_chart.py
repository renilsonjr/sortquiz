"""The bag chart (#615): which belt a labelled bag goes to.

From the owner's chart, 2026-12-10: 36 rows on the paper and Saddle Brook,
which the owner added. Every row is Hard, without exception (owner,
2026-12-11). Transcription and review: docs/season-2/bag-chart.md.

A row is its hub, sort and ZIP together, never a ZIP alone: CACH is at 60500
on Day and on Sunrise, and only the sort tells ORANGE from BROWN.

Like the package questions, these stay out of the route bank, and so out of
tie-breaks, Versus, chart progress and the group report. src/bagChart.js
draws them and repeats the rows for Practice; a test holds the two together.
"""
from dataclasses import dataclass
from random import Random, SystemRandom

from .models import CopyText, LocalizedCopy
from .packages import PackageQuestion, content_digest

_PROMPT = ('Which belt does this bag go to?', '¿A qué color va esta bolsa?')

# hub, sort, city, state, ZIP, belt
ROWS = (
    ('SPRINGFIELD', 'SUNRISE', 'W SPRINGFIELD', 'MA', '01100', 'GOLD'),
    ('CHELMSFORD', 'TWILIGHT', 'CHELMSFORD', 'MA', '01800', 'BLUE'),
    ('HARTFORD', 'NIGHT', 'HARTFORD', 'CT', '06100', 'GOLD'),
    ('MEADOWLANDS', 'NIGHT', 'SECAUCUS', 'NJ', '07000', 'BLUE'),
    ('EWR7 AMAZON RET', 'MORNING', 'AVENEL', 'NJ', '07001', 'BLUE'),
    ('MMU9 AMAZON RET', 'MORNING', 'TETERBORO', 'NJ', '07608', 'RED'),
    ('BAYONNE', 'NIGHT', 'BAYONNE', 'NJ', '07690', 'RED'),
    ('ALBANY', 'NIGHT', 'ALBANY', 'NY', '12200', 'GOLD'),
    ('BUFFALO HUB', 'NIGHT', 'BUFFALO', 'NY', '14200', 'GOLD'),
    ('EAST ZONE REGIONAL HUB', 'SUNRISE', 'MIDDLETOWN', 'PA', '17203-0103', 'YELLOW'),
    ('EAST ZONE REGIONAL HUB', 'NIGHT', 'MIDDLETOWN', 'PA', '17203-0503', 'GREEN'),
    ('BETHLEHEM HUB', 'NIGHT', 'BETHLEHEM', 'PA', '18000', 'GREEN'),
    ('BURTONSVILLE', 'NIGHT', 'BURTONSVILLE', 'MD', '20700', 'YELLOW'),
    ('MEBANE HUB', 'TWILIGHT', 'MEBANE', 'NC', '27535', 'YELLOW'),
    ('FOREST PARK', 'NIGHT', 'FOREST PARK', 'GA', '30500', 'BLUE'),
    ('JACKSONVILLE', 'DAY', 'JACKSONVILLE', 'FL', '32200', 'PINK'),
    ('MONTGOMERY HUB', 'DAY', 'MONTGOMERY', 'AL', '36000', 'BLUE'),
    ('WHITES CREEK', 'TWILIGHT', 'WHITES CREEK', 'TN', '37100', 'BROWN'),
    ('JACKSON HUB', 'TWILIGHT', 'JACKSON', 'MS', '39200', 'BLUE'),
    ('LEXINGTON', 'NIGHT', 'LEXINGTON', 'KY', '40500', 'BROWN'),
    ('LEXINGTON-SOUTH', 'SUNRISE', 'LEXINGTON', 'KY', '40560', 'BROWN'),
    ('COLUMBUS', 'TWILIGHT', 'COLUMBUS', 'OH', '43200', 'ORANGE'),
    ('NORTH BALTIMORE HUB', 'TWILIGHT', 'NORTH BALTIMORE', 'OH', '43590', 'RED'),
    ('INDY 81ST', 'NIGHT', 'INDIANAPOLIS', 'IN', '46200', 'ORANGE'),
    ('CACH', 'DAY', 'HODGKINS', 'IL', '60500', 'ORANGE'),
    ('CACH', 'SUNRISE', 'HODGKINS', 'IL', '60500', 'BROWN'),
    ('JEFFERSON ST', 'SUNRISE', 'JEFFERSON ST', 'IL', '60600', 'YELLOW'),
    ('EARTH CITY', 'NIGHT', 'EARTH CITY', 'MO', '63000', 'BLUE'),
    ('LENEXA', 'TWILIGHT', 'LENEXA', 'KS', '66200', 'BLUE'),
    ('LITTLE ROCK', 'NIGHT', 'LITTLE ROCK', 'AR', '72200', 'BLUE'),
    ('DALLAS', 'NIGHT', 'DALLAS', 'TX', '75200', 'BLUE'),
    ('SWEETWATER HOUSTON', 'DAY', 'HOUSTON', 'TX', '77000', 'BLUE'),
    ('GOODYEAR HUB', 'NIGHT', 'GOODYEAR', 'AZ', '85600', 'BLUE'),
    ('ALBUQUERQUE', 'NIGHT', 'ALBUQUERQUE', 'NM', '87100', 'BLUE'),
    ('EMPIRE BUILDING', 'TWILIGHT', 'RIVERSIDE', 'CA', '91100', 'RED'),
    ('NORTH BAY HUB', 'DAY', 'RICHMOND', 'CA', '94800', 'BROWN'),
    ('SADDLE BROOK', 'NIGHT', 'SADDLE BROOK', 'NJ', '07500', 'BLUE'),
)


@dataclass(frozen=True, slots=True)
class BagQuestion(PackageQuestion):
    hub: str = ''
    sort: str = ''
    city: str = ''
    state: str = ''
    zip_code: str = ''
    # the belts of the same hub's other rows: the mistake worth offering
    rivals: tuple[str, ...] = ()

    def shown(self) -> dict:
        """What the page draws. Says nothing about the answer."""
        return {
            'kind': 'hub_bag', 'hub': self.hub, 'sort': self.sort,
            'city': self.city, 'state': self.state, 'zip': self.zip_code,
        }


def _question(hub, sort, city, state, zip_code, belt) -> BagQuestion:
    others = [row for row in ROWS if row[0] == hub and row[1] != sort]
    en = f'Bag chart: {hub} {sort}, {state} {zip_code}, goes to {belt}.'
    es = f'Tabla de bolsas: {hub} {sort}, {state} {zip_code}, va a {belt}.'
    for row in others:
        en += f' The {row[1]} sort goes to {row[5]}.'
        es += f' El sort {row[1]} va a {row[5]}.'
    key = f'{hub}-{sort}-{zip_code}'.lower().replace(' ', '-')
    return BagQuestion(
        f'bag-{key}', 'hub_bag', belt,
        LocalizedCopy(CopyText(_PROMPT[0], en), CopyText(_PROMPT[1], es)),
        difficulty='Hard', hub=hub, sort=sort, city=city, state=state,
        zip_code=zip_code, rivals=tuple(row[5] for row in others),
    )


ALL = tuple(_question(*row) for row in ROWS)

# Rows as they were before the owner corrected them. Never drawn: a quiz that
# was already sent one still has to find it to be answered and shown.
_BEFORE = (
    # GOLD since 2026-12-27
    _question('BUFFALO HUB', 'NIGHT', 'BUFFALO', 'NY', '14200', 'ORANGE'),
)


def draw(rng: Random | None = None) -> BagQuestion:
    """The one bag chart question of a quiz; every row as likely as the next."""
    return (SystemRandom() if rng is None else rng).choice(ALL)


def find(bank_key: str, content_sha256: str) -> BagQuestion | None:
    """The bag question stored under this key and content, if it is one."""
    for question in ALL + _BEFORE:
        if question.canonical_id == bank_key and content_digest(question) == content_sha256:
            return question
    return None


def draw_options(question, belts, rng) -> list[str]:
    """Four belts: the right one, the same hub's other one, and any others."""
    options = {question.correct_belt, *question.rivals}
    others = [belt for belt in belts if belt not in options]
    options |= set(rng.sample(others, min(len(others), 4 - len(options))))
    result = sorted(options)
    rng.shuffle(result)
    return result
