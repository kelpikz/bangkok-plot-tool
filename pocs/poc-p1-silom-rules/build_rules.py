"""Build the Silom rule table from the checked clauses and the local BMA layers."""

import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from shapely import make_valid
from shapely.geometry import box, shape

import extra_zones


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BBOX = [100.524, 13.715, 100.545, 13.732]
WINDOW = box(*BBOX)
# Inner Bangkok box of the app data. The Silom codes above came from BBOX. The codes below were added from this box.
INNER_BBOX = [100.51, 13.70, 100.56, 13.75]
INNER_WINDOW = box(*INNER_BBOX)
INNER_ONLY = {'2556': {'ย.8', 'พ.4'}, '2568-draft': {'ย.11', 'ย.12', 'พ.6'}}
# Bangkok bounds. The codes in extra_zones.py were added from the whole city layer.
CITY_BBOX = [100.3279, 13.4939, 100.9385, 13.9551]
CITY_WINDOW = box(*CITY_BBOX)
# Draft layer classes for roads, water and railway. They have no use rules.
NOT_ZONES = {'ถนน', 'ถนนเดิมขยาย', 'ถนนโครงการ', 'น้ำ', 'ทางรถไฟ'}
# Zone codes in the whole city layers, without the classes above.
CITY_CODES = {
    '2556': {'ก.1', 'ก.2', 'ก.3', 'ก.4', 'ก.5', 'ย.1', 'ย.2', 'ย.3', 'ย.4', 'ย.5', 'ย.6', 'ย.7', 'ย.8', 'ย.9', 'ย.10',
             'พ.1', 'พ.2', 'พ.3', 'พ.4', 'พ.5', 'อ.1', 'อ.2', 'อ.3', 'ศ.1', 'ศ.2', 'ส.', 'ขาว', 'ทหาร'},
    '2568-draft': {'ก.1', 'ก.2', 'อก.', 'ขก.', 'ย.1', 'ย.2', 'ย.3', 'ย.4', 'ย.5', 'ย.6', 'ย.7', 'ย.8', 'ย.9', 'ย.10',
                   'ย.11', 'ย.12', 'ย.13', 'ย.14', 'ย.15', 'พ.1', 'พ.2', 'พ.3', 'พ.4', 'พ.5', 'พ.6', 'พ.7', 'พ.8',
                   'อ.1', 'อ.2', 'อ.3', 'ส.', 'ทห.'},
}
# 2013 plan clause 53 gives the public open space bonus only in these zones.
OPEN_SPACE_BONUS_ZONES = {'ย.8', 'ย.9', 'ย.10', 'พ.2', 'พ.3', 'พ.4', 'พ.5'}
ZONING_LAYER = ROOT / 'pocs/poc-z2-bma-zoning-data/data'
ORDINANCE_LAYER = ROOT / 'pocs/poc-z5-road-width/data/bmagi_ordinance_zones.geojson'
BUILDING_TYPES = {
    'detached-house': 'Detached house', 'row-house': 'Residential row house',
    'condo': 'Condominium / apartment', 'office': 'Office', 'hotel': 'Hotel',
    'retail': 'Retail / department store / market', 'warehouse': 'Warehouse',
    'factory': 'Factory',
}
PUBLIC_ROAD = 'public road right-of-way'
HOUSING = ['detached-house', 'row-house', 'condo']
NONRESIDENTIAL = ['office', 'hotel', 'retail', 'warehouse', 'factory']


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def reference(id, clause, page):
    return dict(id=id, clause=clause, page=page)


def condition(text, *, road=None, floor=None, height=None, station=None):
    return dict(text=text, minRoadWidthM=road, maxFloorAreaM2=floor,
                maxHeightM=height, maxDistanceToStationM=station)


def use(building_type, status, source, *conditions, verified=True):
    return dict(buildingType=building_type, status=status, conditions=list(conditions),
                source=source, verified=verified)


def access(text, road, station=None, *, floor=None, interchange=False, pier_road=None):
    sentence = f'{text} requires a qualifying {PUBLIC_ROAD} of at least {road} m'
    if station is not None:
        sentence += f' or a location within {station} m of a rail station'
    if interchange:
        sentence += ' or within 800 m of a designated interchange'
    if pier_road is not None:
        sentence += f' or a qualifying public road at least {pier_road} m wide within 250 m of a public Chao Phraya pier'
    return condition(sentence + '.', road=road, floor=floor, station=station)


def area_bands(label, bands, *, floor_area=False, draft=False, hard_cap=False):
    """Encode upper bounds for total floor area only, preserving other area bases in text."""
    basis = 'total building floor area' if floor_area else 'operating area'
    lower = bands[0][0]
    rules = [condition(f'{label} up to {lower:,} m² of {basis} is allowed.',
                       floor=lower if floor_area else None)]
    for lower, upper, road, station, pier_road in bands:
        interval = f'over {lower:,} m²' if upper is None else f'over {lower:,} and up to {upper:,} m²'
        rules.append(access(f'{label} {interval} of {basis}', road, station,
                            floor=upper if floor_area else None, interchange=draft, pier_road=pier_road))
    if hard_cap:
        rules.append(condition(f'{label} over {bands[-1][1]:,} m² of {basis} is prohibited.'))
    return rules


def market(bands, **kwargs):
    return area_bands('Market', bands, hard_cap=True, **kwargs)


def hotel(road, station, *, draft=False, pier_road=None, rooms=80):
    return [condition(f'A hotel with up to {rooms} guest rooms is allowed.'),
            access(f'A hotel with more than {rooms} guest rooms', road, station,
                   interchange=draft, pier_road=pier_road)]


def bonus(text, percent, eligibility, clause, page):
    return dict(text=text, farBonusPct=percent, condition=eligibility,
                source=reference('mr-2556', clause, page), verified=True)


BONUSES = [
    bonus('Affordable or replacement housing. Additional floor area is up to four times the qualifying housing area.', 20,
          'Provide qualifying housing within the project. Low-income residents earn at least 20% below the Bangkok household average. Below-market units cost at least 20% less per m² than the project average. Replacement housing for existing residents must be within 5 km of the former community boundary.', '51(1), 52', 77),
    bonus('Public open space. Additional floor area is up to five times the qualifying public open area.', 20,
          'Provide a public open area or park on the permit site of a public building. Exclude open space required by building control from the bonus area.', '51(2), 53', 77),
    bonus('Stormwater retention. At 1 m³ of retention per 50 m² of land, the bonus is up to 5%. Scale it proportionally up to 20%.', 20,
          'Provide at least 1 m³ of stormwater retention per 50 m² of permit-site area.', '51(4), 55', 78),
    bonus('Certified energy conservation. Levels 1, 2, 3 and 4 qualify for up to 5%, 10%, 15% and 20%.', 20,
          'Use a recognised certification standard. Meet statutory exterior wall and roof heat-transfer standards where the building type and size trigger them.', '51(5), 56', 78),
]

ROAD_2013 = ('Clause 36 road exceptions use legal public right-of-way and qualifying frontage and through access. '
             'For minimum road widths of 12, 16 or 30 m, the minimum frontage is also 12, 16 or 30 m. '
             'The other connected end must be at least 8, 12 or 16 m wide respectively. '
             'The maximum distances from the road boundary are 200, 300 or 500 m respectively. '
             'Check annex-listed roads and widening lines under the Gazette errata.')
ROAD_DRAFT = ('Draft clause 42 road exceptions use legal public right-of-way, qualifying frontage and through access. '
              'For roads of at least 12, 16, 20 or 30 m, minimum frontage matches the width. '
              'The other connected end must be at least 8, 8, 8 or 12 m wide respectively. '
              'The maximum distances from the road boundary are 200, 200, 300 or 500 m respectively. '
              'The draft also points to annex-listed roads.')
STATION_2013 = ('Clause 37 measures 500 m from the rail platform boundary. The clause 54 public parking bonus '
                'names eight stations. Sala Daeng, Silom, Chong Nonsi and nearby stations are outside that list.')
STATION_DRAFT = ('Draft clauses 43 to 45 measure 500, 650 or 800 m from a mass-transit station boundary, '
                 '800 m from a designated interchange boundary, or 250 m from the qualifying pier boundary. '
                 'The numeric station field represents the ordinary rail radius. See each condition for alternatives.')


def operative_uses(code):
    # Clause, first page, hotel page/road, office item/page/bands, retail item/page/bands,
    # market item/page/bands, warehouse item/page, and amending clause/page.
    details = {
        # ย.8 clause 15 as printed in the Gazette: hotel (8), trade (11), office (12), goods storage (14), market (17).
        'ย.8': (15, 30, 30, 16, 12, 31, [(1000, 2000, 12), (2000, 5000, 16), (5000, 10000, 30)], 11, 30, [(5000, 10000, 16), (10000, None, 30)], 17, 31, None, 14, 31, 9, 2),
        'ย.9': (16, 33, 33, 12, 10, 33, [(10000, None, 16)], 9, 33, [(5000, 10000, 12), (10000, None, 16)], 15, 34, [(1000, 2500, 12)], 12, 34, 10, 3),
        'ย.10': (17, 35, 36, 12, 10, 36, [(10000, None, 12)], 9, 36, [(5000, 10000, 12), (10000, None, 16)], 15, 36, [(1000, 2500, 12)], 12, 36, 11, 3),
        'พ.3': (20, 43, 44, 16, 11, 44, [(5000, 10000, 16), (10000, None, 30)], 10, 44, [(5000, 10000, 12), (10000, None, 30)], 16, 45, [(1000, 2500, 12), (2500, 5000, 30)], 13, 45, 14, 4),
        'พ.4': (21, 46, 47, 16, 10, 47, [(10000, None, 16)], 9, 47, [(10000, None, 16)], 15, 47, [(1000, 2500, 12)], 12, 47, 15, 4),
        'พ.5': (22, 48, 49, 12, 10, 49, [(10000, None, 12)], 9, 49, [(10000, None, 16)], 15, 50, [(1000, 2500, 12)], 12, 49, 16, 4),
    }
    (clause, page, hotel_page, hotel_road, office_item, office_page, office_bands,
     trade_item, trade_page, trade_bands, market_item, market_page, market_bands,
     warehouse_item, warehouse_page, amend_clause, amend_page) = details[code]

    def cite(item, page):
        return reference('mr-2556', f'{clause}({item})', page)

    def rail(bands):
        return [(*band, 500, None) for band in bands]

    by_type = {key: use(key, 'allowed', reference('mr-2556', f'{clause} paragraph 2', page))
               for key in HOUSING}
    if code == 'พ.3':
        condo = area_bands('Multifamily housing', rail([(5000, 10000, 16), (10000, None, 30)]), floor_area=True)
        by_type['condo'] = use('condo', 'conditional', cite(9, 44), *condo)
    # ย.8 prohibits office above 10,000 m². Its market item needs road or rail access at every size.
    by_type['office'] = use('office', 'conditional', cite(office_item, office_page),
                            *area_bands('Office', rail(office_bands), hard_cap=code == 'ย.8'))
    by_type['hotel'] = use('hotel', 'conditional', cite(8, hotel_page),
                           *hotel(hotel_road, 500, rooms=50 if code == 'ย.8' else 80))
    if code == 'ย.8':
        market_rules = [access('Market up to 1,000 m² of operating area', 12, 500),
                        access('Market over 1,000 and up to 2,500 m² of operating area', 16, 500),
                        condition('Market over 2,500 m² of operating area is prohibited.')]
    else:
        market_rules = market(rail(market_bands))
    by_type['retail'] = use('retail', 'conditional',
                           reference('mr-2556', f'{clause}({trade_item}), ({market_item}) at p. {market_page}', trade_page),
                           *area_bands('Retail trade', rail(trade_bands)), *market_rules)
    by_type['warehouse'] = use('warehouse', 'conditional', cite(warehouse_item, warehouse_page),
                               access('Goods storage and freight handling', 30),
                               condition('Stock held for sale at that same location is outside the goods-storage definition.'),
                               condition('Agricultural silos and storage of used machinery parts are prohibited. Scrap storage over 100 m² of operating area is prohibited. Licensed fuel and gas storage have separate restrictions.'))
    exception = ' The ordinary exception excludes row buildings and shophouses.' if code in ('พ.4', 'พ.5') else ''
    by_type['factory'] = use('factory', 'conditional', reference('bma-2569', f'{amend_clause}, 20 and annex', amend_page),
                             condition('The ordinary exception requires a factory type and class listed for the zone, compliance with the statutory nuisance or pollution condition, and up to 500 m² of operating area.' + exception),
                             condition('The amendment also admits class 3 water-supply, purification or distribution factories under type 90 when a state agency operates or supervises the activity.'))
    return by_type


def draft_uses(code):
    detail = {
        'ย.11': (16, 48, 48, 16, 650, 12, 49, 12, 13, 15, 49, 22, 50),
        'ย.12': (17, 52, 52, 12, 800, 12, 53, 12, 13, 15, 54, 22, 54),
        'ย.13': (18, 56, 56, 12, 800, None, 57, 10, 11, 13, 57, 20, 58),
        'ย.15': (20, 63, 64, 12, 800, None, 64, 9, 10, 12, 64, 19, 65),
        'พ.5': (25, 78, 78, 16, 650, 12, 79, 10, 11, 13, 79, 20, 80),
        'พ.6': (26, 82, 82, 16, 650, 12, 83, 10, 11, 13, 84, 20, 85),
        'พ.8': (28, 90, 90, 12, 800, None, 91, 10, 11, 13, 91, 20, 92),
    }
    capped = {'พ.5', 'พ.6', 'ย.11', 'ย.12'}  # Their last band has an upper limit. Larger sizes are prohibited.
    (clause, page, hotel_page, hotel_road, hotel_station, hotel_pier, trade_page, trade_item,
     office_item, warehouse_item, warehouse_page, market_item, market_page) = detail[code]

    def cite(item, page):
        return reference('draft-90', f'{clause}({item})', page)

    by_type = {key: use(key, 'allowed', reference('draft-90', f'{clause} paragraph 2', page)) for key in HOUSING}
    if code in ('ย.11', 'ย.12', 'ย.13'):
        by_type['condo'] = use('condo', 'conditional', cite(9 if code == 'ย.13' else 11, trade_page),
                              condition('Multifamily housing is allowed up to 30,000 m² total floor area in one building. Larger buildings are prohibited.', floor=30000))
    if code in ('พ.5', 'พ.6'):
        condo = area_bands('Multifamily housing', [(5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)],
                           floor_area=True, draft=True, hard_cap=True)
        by_type['condo'] = use('condo', 'conditional', cite(9, 78 if code == 'พ.5' else 83), *condo)
    if code == 'พ.8':
        condo = area_bands('Multifamily housing', [(30000, None, 20, 500, None)], floor_area=True, draft=True)
        by_type['condo'] = use('condo', 'conditional', cite(9, 90), *condo)

    office_bands = [(10000, 30000, 12, 800, None), (30000, None, 20, 500, None)]
    if code == 'ย.13':
        office_bands[0] = (10000, 30000, 16, 650, None)
    if code in ('พ.5', 'พ.6'):
        office_bands = [(5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)]
    if code == 'ย.11':
        office_bands = [(1000, 5000, 12, 800, 12), (5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)]
    if code == 'ย.12':
        office_bands = [(2000, 5000, 12, 800, 12), (5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)]
    office = area_bands('Office', office_bands, draft=True, hard_cap=code in capped)
    if code == 'พ.6':
        # Items (11)(ง) and (จ) give lighter access tests to research and design offices.
        research = 'Office mainly for education, research, design, testing, improvement and development of products or technology'
        office += [access(f'{research}, over 5,000 and up to 10,000 m² of operating area', 12, 800, interchange=True, pier_road=12),
                   access(f'{research}, over 10,000 and up to 30,000 m² of operating area', 16, 650, interchange=True, pier_road=12)]
    by_type['office'] = use('office', 'conditional', cite(office_item, trade_page), *office)
    if code == 'ย.12':
        # The draft text sets (ก) up to 50 rooms and (ข) above 80 rooms. It has no rule for 51 to 80 rooms.
        by_type['hotel'] = use('hotel', 'conditional', cite(8, hotel_page),
                               condition('A hotel with up to 50 guest rooms is allowed.'),
                               access('A hotel with more than 80 guest rooms', hotel_road, hotel_station, interchange=True, pier_road=hotel_pier),
                               condition('The draft text gives no rule for 51 to 80 guest rooms. Check this gap with BMA.'))
    else:
        by_type['hotel'] = use('hotel', 'conditional', cite(8, hotel_page),
                               *hotel(hotel_road, hotel_station, draft=True, pier_road=hotel_pier,
                                      rooms=50 if code == 'ย.11' else 80))

    retail_bands = [(5000, 10000, 12, 800, None), (10000, 30000, 16, 650, None), (30000, None, 20, 500, None)]
    market_bands = [(1000, 2500, 12, 800, None)]
    if code in capped:
        retail_bands = [(5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)]
    if code in ('พ.5', 'พ.6'):
        market_bands = [(1000, 2500, 12, 800, 12), (2500, 5000, 20, 500, 16)]
    if code == 'ย.12':
        market_bands = [(1000, 2500, 12, 800, 12)]
    if code == 'พ.8':
        retail_bands = [(10000, 30000, 16, 650, 12), (30000, None, 20, 500, 16)]
    if code == 'ย.11':
        # Every market size needs road, rail or pier access. Above 2,500 m² is prohibited.
        market_rules = [access('Market up to 1,000 m² of operating area', 12, 800, interchange=True, pier_road=12),
                        access('Market over 1,000 and up to 2,500 m² of operating area', 16, 650, interchange=True, pier_road=12),
                        condition('Market over 2,500 m² of operating area is prohibited.')]
    else:
        market_rules = market(market_bands, draft=True)
    by_type['retail'] = use('retail', 'conditional',
                            reference('draft-90', f'{clause}({trade_item}), ({market_item}) at p. {market_page}', trade_page),
                            *area_bands('Retail trade', retail_bands, draft=True, hard_cap=code in capped),
                            *market_rules)
    by_type['warehouse'] = use('warehouse', 'conditional',
                               reference('draft-90', f'{clause}({warehouse_item})–({warehouse_item + 1})', warehouse_page),
                               condition('Storage warehouses are prohibited. Freight warehouses have the following exceptions.'),
                               condition('A freight warehouse up to 1,000 m² of operating area requires a qualifying public road at least 16 m wide and a 12 m setback from the access-side plot boundary.', road=16),
                               condition('A freight warehouse over 1,000 and up to 5,000 m² of operating area requires a qualifying public road at least 30 m wide and a 20 m setback from the access-side plot boundary.', road=30),
                               condition('Freight warehouses over 5,000 m² of operating area are prohibited. Parcel receiving depots are a separate use.'))
    factory = 'The factory type must appear in the draft schedule and operating area may be up to 500 m².'
    if code == 'พ.8':
        factory += ' The exception excludes row buildings and shophouses.'
    research_factory = []
    if code == 'พ.6':
        research_factory = [condition('Class 1 and class 2 factories in the draft schedule are also allowed up to 1,000 m² of operating area when their main purpose is education, research, design, testing, improvement and development of products or technology.')]
    by_type['factory'] = use('factory', 'conditional', cite(1, page), condition(factory), *research_factory)
    return by_type


def intersecting_zones(plan, window=WINDOW):
    data = read_json(ZONING_LAYER / f'zones-{plan}.geojson')
    zones = defaultdict(list)
    for feature in data['features']:
        if not feature['geometry']:
            continue
        geometry = shape(feature['geometry'])
        props = feature['properties']
        if props['zone'] in NOT_ZONES or not box(*geometry.bounds).intersects(window):
            continue
        # Retain the app's bbox candidates, and flag those outside the actual window.
        inside = window.contains(box(*geometry.bounds)) or make_valid(geometry).intersection(window).area > 0
        zones[props['zone']].append((props, inside))
    return zones


def extra_uses(entry, default_source):
    """Turn a hand-read entry of extra_zones.py into the use list."""
    by_type = {}
    for key in BUILDING_TYPES:
        spec = entry['uses'][key]
        rules = []
        for item in spec['conds']:
            if item[0] == 't':
                rules.append(condition(item[1], **item[2]))
            elif item[0] == 'a':
                rules.append(access(item[1], item[2], item[3], floor=item[4], **item[5]))
            else:
                rules.extend(area_bands(item[1], item[2], **item[3]))
        by_type[key] = use(key, spec['status'], reference(spec['src'] or default_source, spec['clause'], spec['page']),
                           *rules, verified=spec['verified'])
    return by_type


def make_zones():
    legal_2013 = read_json(ROOT / 'pocs/poc-z4-real-zoning-map/data/zone-rules.json')
    legal_draft = {
        'ย.11': ('High-density residential', 6, 7, '16', 51),
        'ย.12': ('High-density residential', 6.5, 6.5, '17', 55),
        'ย.13': ('High-density residential', 7, 6, '18', 59),
        'ย.15': ('High-density residential', 8, 5, '20', 66),
        'พ.5': ('Commercial', 7, 5.5, '25', 81),
        'พ.6': ('Commercial', 7, 5.5, '26', 86),
        'พ.8': ('Commercial', 10, 3.5, '28', 93),
        'ส.': ('Government and public facilities', None, None, '35', 109),
        'ทห.': ('Royal and military land', None, None, '1(1)–(2)', 1),
    }
    result = {}
    for plan, expected in [('2556', {'ย.9', 'ย.10', 'พ.3', 'พ.5', 'ส.', 'ทหาร'}),
                           ('2568-draft', set(legal_draft) - INNER_ONLY['2568-draft'])]:
        candidates = intersecting_zones(plan)
        assert set(candidates) == expected, (plan, set(candidates))
        # Add the codes that only the inner Bangkok box reaches. Keep the Silom candidates as they were.
        inner = intersecting_zones(plan, INNER_WINDOW)
        assert set(inner) - set(candidates) == INNER_ONLY[plan] | ({'ขก.'} if plan == '2568-draft' else set()), (plan, set(inner))
        candidates.update({code: inner[code] for code in INNER_ONLY[plan]})
        # Add the codes from the whole city layer that extra_zones.py covers.
        draft = plan == '2568-draft'
        extra = extra_zones.DRAFT if draft else extra_zones.OPERATIVE
        city = intersecting_zones(plan, CITY_WINDOW)
        assert set(city) == CITY_CODES[plan], (plan, set(city) ^ CITY_CODES[plan])
        assert set(extra) <= set(city) and not set(extra) & set(candidates), (plan, set(extra))
        candidates.update({code: city[code] for code in extra})
        for code, features in sorted(candidates.items()):
            if draft:
                category, far, osr, clause, page = {**legal_draft, **extra_zones.DRAFT_LEGAL}[code]
                source = reference('draft-90', clause, page)
            elif code == 'ทหาร':
                category, far, osr = 'Military land', None, None
                source = reference('mr-2556', '3', 1)
            else:
                legal = legal_2013[code]
                category, far, osr = (legal[key] for key in ('category', 'far', 'osr'))
                source = reference('mr-2556', legal['clause'], legal['page'])
            subzones = {props['subzone']: dict(far=far, osr=osr)
                        for props, _ in features if props['subzone'] is not None}
            notes = ['The 90-day consultation draft is a proposal.'] if draft else [
                'The 2013 plan is operative as amended.',
                'Check the mapped open-space and planned-road restrictions under clauses 34, 38–45. These can add plot-specific limits.']
            bbox_only = sorted({p['subzone'] or code for p, inside in features if not inside})
            if bbox_only:
                where = 'inner Bangkok window' if code in INNER_ONLY[plan] else 'window'
                notes.append(f'Feature bounds overlap the {where} for {", ".join(bbox_only)}. Those polygons have no area inside the {where}.')

            if code == 'ส.':
                notes.append('The plan specifies no FAR or OSR for this zone.')
                purpose = condition('The use must serve or be connected to government, religion, education, public utilities, public facilities or public benefit, or benefit a state activity. Ordinary unrelated private development is prohibited.')
                by_type = {key: use(key, 'conditional', source, purpose) for key in BUILDING_TYPES}
            elif code in ('ทหาร', 'ทห.'):
                notes.append('The plan exempts royal precincts and land used or reserved for military purposes. Apply the rules governing that land.')
                by_type = {key: use(key, 'unknown', source, condition('Use depends on the legal designation and governing restrictions for this land.'), verified=False)
                           for key in BUILDING_TYPES}
            elif draft:
                for props, _ in features:
                    assert (props['far_layer'], props['osr_layer']) == (far, osr), props
                planting = ('Keep at least 50% of the required open space permeable for planting.' if code in extra else
                            'Keep at least 50% of required open space permeable and at least 30% planted. Large buildings have additional planting and retention specifications.')
                notes.extend([ROAD_DRAFT, STATION_DRAFT,
                              'FAR is floor area divided by site area. OSR is uncovered open space divided by total floor area, as a percentage.',
                              planting])
                by_type = extra_uses(extra[code], 'draft-90') if code in extra else draft_uses(code)
            else:
                notes.extend([ROAD_2013, STATION_2013,
                              'FAR is floor area divided by site area. OSR is uncovered open space divided by total floor area, as a percentage.',
                              'Meet the Building Control open-space minimum too. Keep at least 50% of qualifying open space permeable for planting.',
                              'The combined increase from clauses 51 to 56 is capped at 20% of base FAR under clause 57.'])
                if code == 'พ.3':
                    notes.append('Detached and semi-detached houses are outside clause 20 density limits.')
                if code in extra:
                    assert extra[code]['far_page'] == legal['page'], code
                    notes.extend(extra[code].get('notes', []))
                    by_type = extra_uses(extra[code], 'mr-2556')
                else:
                    by_type = operative_uses(code)
            if code in extra and draft:
                notes.extend(extra[code].get('notes', []))
            # Clause 53 (public open space) names its zones. The other bonuses apply to all residential and building use.
            bonuses = BONUSES if code in OPEN_SPACE_BONUS_ZONES or code not in extra else BONUSES[:1] + BONUSES[2:]

            result[f'{plan}:{code}'] = dict(plan=plan, code=code, category=category, far=far, osr=osr,
                                          subzones=subzones, source=source,
                                          uses=[by_type[key] for key in BUILDING_TYPES],
                                          bonuses=bonuses if far is not None and not draft else [], notes=notes)
    return result


def control(id, title, text, source, *, types=None, area=None, height=None, road=None,
            frontage=None, setback=None, formula=None):
    return dict(id=id, title=title, text=text,
                appliesTo=dict(buildingTypes=types or ['*'], minFloorAreaM2=area, minHeightM=height),
                requirement=dict(minRoadWidthM=road, minFrontageM=frontage, setbackM=setback,
                                 maxHeightFormula=formula), source=source, verified=True)


def building_control():
    def mr55(clause, page):
        return reference('mr-55', clause, page)

    def bma(clause, page):
        return reference('bma-2544', clause, page)

    road_clause = reference('mr-50', '5 replacing MR 33 clause 2', 2)
    tall = 'For a high-rise at least 23 m tall or an extra-large building of at least 10,000 m²'
    setback_classes = ('Applies to buildings over two storeys or over 8 m, row buildings, shophouses, row houses, '
                       'commercial or public buildings, factories, warehouses and signs.')
    return [
        control('large-building-definition', 'Large-building threshold',
                'A building is large above 2,000 m². At 15 m or taller, a building over 1,000 m² also qualifies. Use floor area in the same building and the clause 1 height datum.',
                mr55('1', 2)),
        control('high-rise-and-extra-large-definition', 'High-rise and extra-large thresholds',
                'An occupiable building is high-rise at 23 m or taller. Measure from construction ground level to the roof deck or, for a gable or hip roof, the top of the highest storey wall. An extra-large building has at least 10,000 m² summed across all storeys of one building or in any single storey.',
                reference('mr-33', '1', 1)),
        control('large-building-road-10m', 'Extra-large building access up to 30,000 m²',
                'For an extra-large building of 10,000 to 30,000 m² inclusive, provide 12 m of direct frontage on a public road. The road must have at least 10 m of continuous right-of-way to another public road at least 10 m wide.',
                road_clause, area=10000, road=10, frontage=12),
        control('high-rise-road-10m', 'High-rise access up to 30,000 m²',
                'For a high-rise at least 23 m tall with total floor area up to 30,000 m², provide 12 m of direct frontage on a public road. The road must have at least 10 m of continuous right-of-way to another public road at least 10 m wide.',
                road_clause, height=23, road=10, frontage=12),
        control('large-building-road-18m', 'Extra-large building access above 30,000 m²',
                'Above 30,000 m² in one building, provide at least 12 m of direct frontage. The public road must have at least 18 m of continuous right-of-way to another public road at least 18 m wide.',
                road_clause, area=30000, road=18, frontage=12),
        control('high-rise-site-access', 'Fire-engine access from the road',
                f'{tall}, keep a continuous 12 m-wide strip open from the frontage to the building site for fire engines.', road_clause, frontage=12),
        control('high-rise-fire-road', 'Fire-engine road around the building',
                f'{tall}, provide a continuous uncovered fire-engine road with at least 6 m of traffic surface around the building. Use a binding road construction or widening line where applicable.',
                reference('mr-50', '6 replacing MR 33 clause 3', 2)),
        control('high-rise-boundary-setback', 'High-rise and extra-large setbacks',
                f'{tall}, keep the outermost building extent at least 6 m from other owners’ land and public-road boundaries. This applies below ground and excepts foundations.',
                reference('mr-50', '7 replacing MR 33 clause 4', 3), setback=6),
        control('high-rise-far', 'High-rise and extra-large national FAR ceiling',
                f'{tall}, the total floor area of all buildings on the permit site may be at most 10 times the site area. Apply any lower planning limit.',
                reference('mr-50', '7 replacing MR 33 clause 5', 3)),
        control('road-centre-under-6m', 'Setback on a public road under 6 m wide',
                'Keep the building line at least 3 m from the public-road centreline if the legal road width is under 6 m. Building classes in the next setback tiers must also meet their applicable rule.',
                mr55('41 paragraph 1', 9), setback=3),
        control('road-centre-under-10m', 'Setback on a public road under 10 m wide',
                f'{setback_classes} If the public road is under 10 m wide, keep the building line 6 m or more from the centreline.',
                mr55('41 paragraph 2(1)', 9), setback=6),
        control('road-edge-10-to-20m', 'Setback on a public road 10 to 20 m wide',
                f'{setback_classes} For a road 10 to 20 m wide inclusive, set back at least one tenth of the legal road width from the near road boundary.',
                mr55('41 paragraph 2(2)', 9)),
        control('road-edge-over-20m', 'Setback on a public road over 20 m wide',
                f'{setback_classes} On a road over 20 m wide, set back at least 2 m from the near road boundary.',
                mr55('41 paragraph 2(3)', 9), setback=2),
        control('bma-road-setbacks', 'Bangkok road setbacks',
                'Bangkok also uses the 3 m centreline setback for public roads under 6 m and the 6 m, one-tenth-width, and 2 m tiers for its listed classes. The city includes large buildings. It has an exception for residential buildings of up to 1,000 m² with no more than three storeys or no more than 10 m of height. Check MR 55 separately.',
                bma('50', 15)),
        control('bma-corner-chamfer', 'Bangkok corner-lot chamfer',
                'At a public-road corner where the road is 3 to 8 m wide and the angle is under 135 degrees, cut the corner by at least 4 m symmetrically. Keep fences, walls, and building projections out of the chamfer.',
                bma('51', 15)),
        control('road-height-plane', 'Building height across a public road',
                'At each building point, the height may be at most twice the perpendicular horizontal distance to the far boundary of the nearest public road. Use the clause 44 vertical datum and its gable or hip roof rule.',
                mr55('44', 9), formula='2 * distanceToOppositeRoadBoundaryM'),
        control('road-height-corner-through', 'Height at corners and through lots',
                'For unequal public roads flanking a building, use the wider road if the roads are up to 60 m apart and the building is up to 60 m wide along it. At a corner use the wider road with up to 60 m of building length along the narrow road, or 15 m for row buildings or shophouses.',
                mr55('45–46', 10)),
        control('bma-road-height', 'Bangkok road height and wide-road exception',
                'Bangkok also uses the twice-distance height limit with its road-level datum. If the building is on or within 100 m of a public road at least 80 m wide and has at least 12 m of access width to it, clause 49 uses the widest public road for the height calculation. Check the national rule too.',
                bma('5(7), 49', 14)),
        control('waterway-under-10m', 'Public waterway narrower than 10 m',
                'For a public river, ditch or canal under 10 m wide, keep at least 3 m from the legal water boundary. The clause excepts specified water structures and uncovered parking.',
                mr55('42 paragraph 1', 9), setback=3),
        control('waterway-10m-or-more', 'Public waterway at least 10 m wide',
                'For a public river, ditch or canal at least 10 m wide, keep at least 6 m from the legal water boundary. The clause excepts specified water structures and uncovered parking.',
                mr55('42 paragraph 1', 9), setback=6),
        control('large-public-water', 'Large public water body setback',
                'Keep at least 12 m from the legal boundary of a large public water body such as a lake or the sea. The clause excepts specified water structures and uncovered parking.',
                mr55('42 paragraphs 2–3', 9), setback=12),
        control('residential-open-space-mr55', 'National residential open-space minimum',
                'For each residential building or unit, including mixed residential use, provide uncovered open space equal to at least 30% of the largest floor. Clause 35 has an exception for qualifying row buildings and shophouses.',
                mr55('33(1)–(2), 35', 7), types=HOUSING),
        control('nonresidential-open-space-mr55', 'National non-residential open-space minimum',
                'For each wholly non-residential building or unit, provide uncovered open space equal to at least 10% of the largest floor. Mixed residential use uses 30%.',
                mr55('33(2)', 7), types=NONRESIDENTIAL),
        control('residential-open-space-bma', 'Bangkok residential open-space minimum',
                'For residential or mixed residential use, provide uncovered open space equal to at least 30% of the land area.',
                bma('52(1)–(2)', 15), types=HOUSING),
        control('nonresidential-open-space-bma', 'Bangkok non-residential open-space minimum',
                'For wholly non-residential use, provide uncovered open space equal to at least 10% of the land area.',
                bma('52(2)', 15), types=NONRESIDENTIAL),
        control('high-rise-open-space', 'High-rise and extra-large open-space minimum',
                f'{tall}, provide uncovered open space of at least 30% of the permit site for residential or mixed residential use and 10% for wholly non-residential use.',
                reference('mr-50', '7 replacing MR 33 clause 6', 3)),
        control('row-house-open-space', 'Row-house front, rear and end gaps',
                'Provide at least 3 m clear in front and 2 m behind a residential row house. Provide a 4 m through gap between rows at 10 units or 40 m of continuous length.',
                mr55('36', 8), types=['row-house']),
        control('warehouse-boundary-setbacks', 'Warehouse side clearances',
                'At 100 to 500 m² inclusive, a warehouse needs 6 m clear on two sides and 3 m on the others. Above 500 m², provide 10 m on two sides and 5 m on the others. Industrial estates have a separate exception.',
                mr55('38', 8), types=['warehouse'], area=100),
        control('factory-boundary-setbacks', 'Factory side clearances',
                'At 200 to 500 m² of operating floor area, provide 3 m clear on two sides with blank walls and 6 m on the others. At 500 to 1,000 m², provide 6 m on all sides. Above 1,000 m², provide 10 m on all sides. Both first bands include 500 m² in the text. Industrial estates have a separate exception.',
                mr55('39', 8), types=['factory']),
        control('boundary-wall-openings', 'Setbacks for walls and balconies',
                'For walls with openings and for balconies, keep 2 m from the boundary at up to 9 m of building height, or 3 m above 9 m and below 23 m. A closer blank wall needs 0.5 m clearance and a 1.8 m solid roof-deck wall on that side. A building up to 15 m may use the boundary with written neighbour consent and those blank-wall conditions.',
                mr55('50', 11)),
        control('bma-perimeter-open-space', 'Bangkok building perimeter clearance',
                'Provide 1 m clear around ordinary buildings up to 15 m tall and 2 m above 15 m. Bangkok gives dwellings up to 300 m² a local exception. Clause 56 governs their blank walls. Check the national wall rule too.',
                bma('55–56', 16)),
        control('bma-parking-access-6m', 'Access for 15 or more parking spaces',
                'For 15 or more spaces, connect to a public way at least 6 m wide that continues to a wider public way. The access itself must be at least 6 m, or 3.5 m one-way. Intersection and bridge-clearance rules also apply.',
                bma('88–91', 29), road=6),
    ]


def height_overlays():
    details = {
        '3.1': ('Former Bangkok construction and change-of-use restrictions, Area 2', None,
                'BMA polygon 147. The 2023 repealing ordinance, clause 3(1)–(3), repealed all three instruments. The polygon remains in the BMA layer as a historical record.'),
        '6.28': ('Narathiwat Ratchanakharin roadside building ordinance, B.E. 2540', 12,
                 'BMA polygon 121. Clause 3 applies within 15 m of the road boundary on both sides from Surawong Road toward the river. It caps height at 12 m from road level to the highest part and total floor area at 1,000 m². It restricts row buildings, shophouses, commercial buildings, theatres, hotels, shopping centres, warehouses and factories. Keep 1 m from plot boundaries and 2 m from other buildings. The ordinance has exceptions for qualifying small one-storey shops, fuel stations and underground parking.'),
        '7.1': ('Bangkok retail and wholesale ordinance, B.E. 2548, Area 3', None,
                'BMA polygon 104. Clause 4(c) permits qualifying mixed-goods retail and wholesale premises of 300–1,000 m² subject to conditions. These include 30 m connected public road width, 50 m front and 6 m side and rear setbacks, 30% lot open space, and 500 m separation from specified uses.'),
        '7.2': ('Bangkok signs ordinance, B.E. 2549, Area 3', None,
                'BMA polygon 129. Clause 4 restricts signs. The exception for qualifying business identity signs includes 5 m² and 12 m limits. This is a sign control.'),
    }
    rows = []
    for feature in read_json(ORDINANCE_LAYER)['features']:
        if not feature['geometry'] or make_valid(shape(feature['geometry'])).intersection(WINDOW).area == 0:
            continue
        props = feature['properties']
        name, height, note = details[props['BD_CODE']]
        gazette = props['BD_DETAIL'].translate(str.maketrans('๐๑๒๓๔๕๖๗๘๙', '0123456789'))
        if props['BD_CODE'] == '7.1':
            gazette = 'Vol. 122, Special Part 36 Ng, p. 5, 30 April 2005'
        rows.append(dict(name=name, gazette=gazette, pdfUrl=props['BD_URL1'].strip(), maxHeightM=height, note=note))
    assert len(rows) == 4
    return rows


def source(id, title, url, local_path=None):
    if local_path:
        assert (ROOT / local_path).is_file(), local_path
    return dict(id=id, title=title, url=url, localPath=local_path)


def sources():
    source_dir = 'pocs/poc-p1-silom-rules/sources'
    return [
        source('mr-2556', 'Bangkok Comprehensive Plan B.E. 2556. Gazette vol. 130 part 41 Ko and October errata.',
               'https://webportal.bangkok.go.th/public/user_files_editor/75/basic_info/Laws/03_Yota/MinReg_Pungmueng_2556.pdf', f'{source_dir}/plan.pdf'),
        source('bma-2569', 'March 2026 Bangkok Comprehensive Plan amendment. Gazette vol. 143 special part 66 Ng.',
               'https://download.asa.or.th/03media/04law/cpa/bb69-bma.pdf', f'{source_dir}/amendment.pdf'),
        source('draft-90', 'BMA fourth revision, 90-day public draft land-use provisions, August 2026.',
               'https://drive.google.com/file/d/1TUHldvRIL8-BdzsExLCSg7rRtSFopKLl/view', f'{source_dir}/draft-land-use.pdf'),
        source('draft-90-factory-schedule', 'BMA fourth revision, factory schedule annex to the 90-day public draft.',
               'https://drive.google.com/file/d/1IhzY0IAnkcfipZssbT9nRcw2AMti-SaI/view', f'{source_dir}/draft-factory-schedule.pdf'),
        source('bma-zones-2556', 'BMA operative zoning polygons.',
               'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1',
               'pocs/poc-z2-bma-zoning-data/data/zones-2556.geojson'),
        source('bma-zones-draft', 'BMA land-use polygons for the 90-day draft.',
               next(iter(intersecting_zones('2568-draft').values()))[0][0]['source_url'],
               'pocs/poc-z2-bma-zoning-data/data/zones-2568-draft.geojson'),
        source('mr-55', 'Ministerial Regulation 55 B.E. 2543, current text through MR 68.',
               'https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf', f'{source_dir}/mr55-consolidated.pdf'),
        source('mr-55-original', 'Ministerial Regulation 55 B.E. 2543, text published by the Office of the Official Information Commission.',
               'https://infocenter.oic.go.th/upload/cms/1792382006_7336.pdf'),
        source('mr-33', 'Ministerial Regulation 33 B.E. 2535, Council of State text hosted by Baan Wan municipality.',
               'https://www.baanwan.go.th/www/file/law/file7.35.pdf', f'{source_dir}/mr33.pdf'),
        source('mr-50', 'Ministerial Regulation 50 B.E. 2540 amending MR 33, Council of State text hosted by Baan Wan municipality.',
               'https://www.baanwan.go.th/www/file/law/file7.52.pdf', f'{source_dir}/mr50.pdf'),
        source('bma-2544', 'Bangkok Building Control Ordinance B.E. 2544.',
               'https://webportal.bangkok.go.th/public/user_files_editor/76/law/y07.pdf'),
        source('bma-ordinance-polygons', 'BMA ordinance GIS layer. The Gazette controls the legal coverage.',
               'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/2',
               'pocs/poc-z5-road-width/data/bmagi_ordinance_zones.geojson'),
        source('narathiwat-2540', 'Narathiwat roadside ordinance, BMA text in an official information centre compilation.',
               'https://infocenter.oic.go.th/FILEWEB/CABINFOCENTER9/DRAWER017/GENERAL/DATA0003/00003161.PDF#page=115'),
        source('retail-2548', 'Bangkok retail and wholesale ordinance, Gazette facsimile.',
               'https://download.asa.or.th/03media/04law/cba/bb/bb48-bma.pdf', f'{source_dir}/retail-overlay.pdf'),
        source('signs-2549', 'Bangkok signs ordinance, Gazette facsimile hosted by Bangkok Metropolitan Council.',
               'https://bmc.go.th/wp-content/uploads/2020/05/213.pdf', f'{source_dir}/sign-overlay.pdf'),
        source('bma-repeal-2566', 'Bangkok repeal ordinance B.E. 2566. Gazette vol. 140 special part 68 Ng, pp. 22–23, 22 March 2023.',
               'https://webportal.bangkok.go.th/public/user_files_editor/121/ข้อบัญญัติกรุงเทพมหานคร เรื่อง ยกเลิกเทศบัญญัติของเทศบาลนครกรุงเทพและข้อบัญญัติกรุงเทพมหานคร พ.ศ. 2566.pdf'),
        source('bma-historical-2505', 'Repealed municipal ordinance No. 5, B.E. 2505. Gazette vol. 80, part 29, p. 178.',
               'http://www.ratchakitcha.soc.go.th/DATA/PDF/2506/A/029/178.PDF'),
        source('bma-historical-2525', 'Repealed change-of-use ordinance B.E. 2525. Gazette vol. 99, special part 33, p. 22.',
               'http://www.ratchakitcha.soc.go.th/DATA/PDF/2525/A/033/22.PDF'),
    ]


def main():
    table = dict(
        meta=dict(area='Bangkok', bbox=CITY_BBOX,
                  generatedAt=datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
                  disclaimer='Reference only. Verify the legal plot boundary, road right-of-way, and applicable texts with BMA before relying on a result. Draft provisions are proposals. Text controls any threshold, exception or alternative that the numeric fields cannot express.',
                  sources=sources()),
        buildingTypes=[dict(id=id, label=label) for id, label in BUILDING_TYPES.items()],
        zones=make_zones(),
        buildingControl=building_control(),
        overlays=dict(stationRadiusM=500, heightControl=height_overlays()),
    )
    output = ROOT / 'app/public/plot/rules-silom.json'
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(table, ensure_ascii=False, allow_nan=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
