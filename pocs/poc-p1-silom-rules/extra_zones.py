"""Hand-read use rules for the zone codes outside the Silom and inner Bangkok boxes.

Pure data. build_rules.py turns each entry into the rule format.
Pages are Gazette pages of the PDFs in sources/. For the 2026 amendment they are the page of the PDF file.
Each condition is a tuple:
  ('t', text, {road, floor, station})        plain condition
  ('a', label, road, station, floor, extra)  "label requires a public road of at least <road> m (or rail within <station> m)"
  ('b', label, bands, {floor_area, hard_cap}) area bands, same as area_bands() in build_rules.py
"""


def T(text, *, road=None, floor=None, station=None):
    return ('t', text, dict(road=road, floor=floor, station=station))


def A(label, road, station=None, floor=None, **kwargs):
    return ('a', label, road, station, floor, kwargs)


def B(label, bands, **kwargs):
    return ('b', label, bands, kwargs)


def U(status, clause, page, *conds, src=None, verified=True):
    return dict(status=status, clause=clause, page=page, conds=list(conds), src=src, verified=verified)


RAIL = 500  # 2013 plan: rail platform radius in metres
FACTORY_ANNEX = 'A factory must be a type, class and size listed for the zone in the plan annex.'
NUISANCE = 'It must cause no public-health nuisance and no pollution under the environmental laws.'
STATE_WATER = ('The amendment also admits class 3 water-supply, purification or distribution factories under type 90 '
               'when a state agency operates or supervises the activity.')
SIZE_ANNEX = 'All factories are prohibited except types, classes and sizes listed for this zone in the plan annex.'
HEIGHT = 'Height may be at most 12 m, measured from road level to the top of the highest wall.'
RD_OFFICE = 'Office mainly for education, research, design, testing, improvement and development of products or technology'
RD_FACTORY = ('Class 1 and class 2 factories mainly for education, research, design, testing, improvement and '
              'development of products or technology are also allowed')
NO_STORAGE = 'Goods storage, freight receiving stations and freight handling are prohibited.'
STORAGE = 'Goods storage, freight receiving stations and freight handling'
ROW = 'row rooms and shophouses'
SEMI_ROW = 'semi-detached houses, row houses, row rooms, shophouses and multifamily buildings'


def market(*tiers, cap=None, draft=False):
    """Market tiers (up_to, road, station) in order. cap is the upper limit when larger markets are prohibited."""
    rules, lower = [], 0
    extra = dict(interchange=True) if draft else {}
    for upper, road, station in tiers:
        if lower == 0:
            label = f'Market up to {upper:,} m² of operating area'
        elif upper is None:
            label = f'Market over {lower:,} m² of operating area'
        else:
            label = f'Market over {lower:,} and up to {upper:,} m² of operating area'
        rules.append(A(label, road, station, **extra))
        lower = upper
    if cap:
        rules.append(T(f'Market over {cap:,} m² of operating area is prohibited.'))
    return rules


def hotel(*tiers, free=None, cap=None, draft=False):
    """Hotel tiers (up_to_rooms, road, station). free is the room count that needs no road. cap prohibits above it."""
    rules, lower = [], 0
    extra = dict(interchange=True) if draft else {}
    if free:
        rules.append(T(f'A hotel with up to {free} guest rooms is allowed.'))
        lower = free
    for upper, road, station in tiers:
        label = (f'A hotel with up to {upper} guest rooms' if lower == 0 else
                 f'A hotel with more than {lower} guest rooms' if upper is None else
                 f'A hotel with more than {lower} and up to {upper} guest rooms')
        rules.append(A(label, road, station, **extra))
        lower = upper
    if cap:
        rules.append(T(f'A hotel with more than {cap} guest rooms is prohibited.'))
    return rules


def amended_factory(clause, page, text, *extra):
    return U('conditional', f'{clause}, 20 and annex', page, T(text), *extra, T(STATE_WATER), src='bma-2569')


OPERATIVE = {
    'ย.1': dict(clause='8', page=7, far_page=9, uses=dict(
        **{'detached-house': U('allowed', '8 paragraph 2', 7,
                               T('Land subdivision for detached houses needs plots of at least 100 square wa (400 m²).'),
                               T('Semi-detached houses are allowed only in subzones ย.1-1 and ย.1-4, on plots of at least 50 square wa (200 m²).')),
           'row-house': U('conditional', '8(11)(ค), (12)(ข)', 8,
                          T('Row houses are allowed only in subzones ย.1-1 and ย.1-4, on plots of at least 30 square wa (120 m²). Row rooms and shophouses are prohibited.')),
           'condo': U('prohibited', '8(12)', 8, T('Multifamily buildings are prohibited.')),
           'office': U('conditional', '8(14)', 8, T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
           'hotel': U('prohibited', '8(8)', 7, T('Hotels are prohibited.')),
           'retail': U('conditional', '8(13), (18)', 8,
                       T('Trade is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other trade is prohibited.'),
                       *market((1000, 12, None), cap=1000)),
           'warehouse': U('prohibited', '8(16)', 8, T(NO_STORAGE)),
           'factory': U('conditional', '8(1)', 7, T(SIZE_ANNEX), T(STATE_WATER))}),
        notes=['Height may be at most 12 m, measured from road level to the top of the highest wall (clause 8 paragraph 3 item 4).']),
    'ย.2': dict(clause='9', page=9, far_page=12, uses=dict(
        **{'detached-house': U('allowed', '9 paragraph 2', 9,
                               T('Land subdivision for detached or semi-detached houses needs plots of at least 50 square wa (200 m²).')),
           'row-house': U('conditional', '9(12)(ก)–(ข)', 10,
                          A('A row house', 12), A('Row rooms and shophouses', 16),
                          T('Plots for these types must be at least 20 square wa (80 m²).')),
           'condo': U('conditional', '9(12)(ค)', 10,
                      A('Multifamily housing up to 1,000 m² of total building floor area', 16, floor=1000),
                      T('Multifamily housing over 1,000 m² of total floor area is prohibited.')),
           'office': U('conditional', '9(14)', 11,
                       T('Office up to 100 m² of operating area is allowed.'),
                       A('Office over 100 and up to 300 m² of operating area', 16),
                       A('Office in a row room or shophouse', 16),
                       A(f'{RD_OFFICE}, up to 500 m² of operating area (up to 2,000 m² in subzone ย.2-11)', 16),
                       T('Other office over 300 m² of operating area is prohibited.')),
           'hotel': U('conditional', '9(8)', 10, *hotel((50, 16, None), (80, 30, None), cap=80)),
           'retail': U('conditional', '9(13), (18)', 11,
                       T('Trade up to 100 m² of operating area is allowed.'),
                       A('Trade in a row room or shophouse', 16),
                       A('Trade over 100 and up to 300 m² of operating area, with at least 6 m of open space in front of the building', 16),
                       A('Trade over 300 and up to 500 m² of operating area, with at least 6 m of open space in front of the building', 30),
                       T('Trade over 500 m² of operating area is prohibited.'),
                       *market((1000, 12, None), cap=1000)),
           'warehouse': U('prohibited', '9(16)', 11, T(NO_STORAGE)),
           'factory': amended_factory('3', 1, f'{FACTORY_ANNEX} It must not be a row-room or shophouse factory and may have up to 100 m² of operating area. {NUISANCE}',
                                      T(f'{RD_FACTORY} up to 300 m² of operating area. {NUISANCE}'))}),
        notes=['Height may be at most 12 m, measured from road level to the top of the highest wall (clause 9 paragraph 3 item 4).']),
    'ย.3': dict(clause='10', page=13, far_page=16, uses=dict(
        **{'detached-house': U('allowed', '10 paragraph 2', 13),
           'row-house': U('allowed', '10 paragraph 2', 13),
           'condo': U('conditional', '10(11)', 14,
                      *[B('Multifamily housing', [(1000, 10000, 30, RAIL, None)], floor_area=True, hard_cap=True)]),
           'office': U('conditional', '10(13)', 14,
                       T('Office up to 300 m² of operating area is allowed.'),
                       A('Office over 300 and up to 500 m² of operating area', 16, RAIL),
                       A('Office in a row room or shophouse', 12, RAIL),
                       A(f'{RD_OFFICE}, over 300 and up to 1,000 m² of operating area', 16, RAIL),
                       T('Other office over 500 m² of operating area is prohibited.')),
           'hotel': U('conditional', '10(8)', 13, *hotel((50, 16, RAIL), (80, 30, RAIL), cap=80)),
           'retail': U('conditional', '10(12), (17)', 14,
                       T('Trade up to 300 m² of operating area is allowed.'),
                       A('Trade in a row room or shophouse', 12, RAIL),
                       A('Trade over 300 and up to 500 m² of operating area', 16, RAIL),
                       A('Trade over 500 and up to 1,000 m² of operating area', 30, RAIL),
                       T('Trade over 1,000 m² of operating area is prohibited.'),
                       *market((1000, 12, RAIL), (2500, 16, RAIL), (None, 30, RAIL))),
           'warehouse': U('prohibited', '10(15)', 15, T(NO_STORAGE)),
           'factory': amended_factory('4', 1, f'{FACTORY_ANNEX} It may have up to 300 m² of operating area. {NUISANCE}',
                                      T(f'{RD_FACTORY} up to 500 m² of operating area. {NUISANCE}'))})),
    'ย.4': dict(clause='11', page=16, far_page=20, uses=dict(
        **{'detached-house': U('allowed', '11 paragraph 2', 16),
           'row-house': U('allowed', '11 paragraph 2', 16),
           'condo': U('conditional', '11(11)', 17,
                      B('Multifamily housing', [(2000, 10000, 10, RAIL, None)], floor_area=True, hard_cap=True),
                      T('Housing for low-income residents built by Bangkok, the National Housing Authority or a community-development organisation is excepted.')),
           'office': U('conditional', '11(13)', 18,
                       T('Office up to 300 m² of operating area is allowed.'),
                       A('Office over 300 and up to 500 m² of operating area', 12, RAIL),
                       A('Office over 500 and up to 1,000 m² of operating area', 16, RAIL),
                       A(f'{RD_OFFICE}, over 300 and up to 500 m² of operating area', 12, RAIL),
                       A(f'{RD_OFFICE}, over 500 and up to 2,000 m² of operating area', 16, RAIL),
                       T('Other office over 1,000 m² of operating area is prohibited.')),
           'hotel': U('conditional', '11(8)', 17,
                      A('A hotel with up to 50 guest rooms', 16, RAIL),
                      A('A hotel with more than 50 and up to 80 guest rooms', 30),
                      T('A hotel with more than 80 guest rooms is prohibited.')),
           'retail': U('conditional', '11(12), (17)', 18,
                       T('Trade up to 1,000 m² of operating area is allowed.'),
                       A('Trade over 1,000 and up to 2,000 m² of operating area', 16, RAIL),
                       T('Trade over 2,000 m² of operating area is prohibited.'),
                       *market((1000, 12, RAIL), (2500, 16, RAIL), (None, 30, RAIL))),
           'warehouse': U('prohibited', '11(15)', 18, T(NO_STORAGE)),
           'factory': amended_factory('5', '1–2', f'{FACTORY_ANNEX} It may have up to 300 m² of operating area. {NUISANCE}',
                                      T(f'{RD_FACTORY} up to 500 m² of operating area. {NUISANCE}'))})),
    'ย.5': dict(clause='12', page=20, far_page=23, uses=dict(
        **{'detached-house': U('allowed', '12 paragraph 2', 20),
           'row-house': U('allowed', '12 paragraph 2', 20),
           'condo': U('conditional', '12(11)', 21,
                      B('Multifamily housing', [(10000, None, 30, RAIL, None)], floor_area=True),
                      T('Housing for low-income residents built by Bangkok, the National Housing Authority or a community-development organisation is excepted.')),
           'office': U('conditional', '12(13)', 21,
                       T('Office up to 300 m² of operating area is allowed.'),
                       A('Office over 300 and up to 1,000 m² of operating area', 12, RAIL),
                       A(f'{RD_OFFICE}, over 300 and up to 500 m² of operating area', 12, RAIL),
                       A(f'{RD_OFFICE}, over 500 and up to 2,000 m² of operating area', 16, RAIL),
                       T('Other office over 1,000 m² of operating area is prohibited.')),
           'hotel': U('conditional', '12(8)', 20, *hotel((80, 16, RAIL), (None, 30, RAIL), free=50)),
           'retail': U('conditional', '12(12), (18)', 21,
                       T('Trade up to 2,000 m² of operating area is allowed.'),
                       A('Trade over 2,000 and up to 5,000 m² of operating area', 16, RAIL),
                       A('Trade over 5,000 and up to 10,000 m² of operating area', 30, RAIL),
                       T('Trade over 10,000 m² of operating area is prohibited.'),
                       *market((1000, 12, RAIL), (2500, 16, RAIL), (5000, 30, RAIL), cap=5000)),
           'warehouse': U('conditional', '12(15)', 22, A(STORAGE, 30)),
           'factory': amended_factory('6', 2, f'{FACTORY_ANNEX} It may have up to 500 m² of operating area. {NUISANCE}')})),
    'ย.6': dict(clause='13', page=23, far_page=26, uses=dict(
        **{'detached-house': U('allowed', '13 paragraph 2', 23),
           'row-house': U('allowed', '13 paragraph 2', 23),
           'condo': U('conditional', '13(11)', 24,
                      B('Multifamily housing', [(10000, None, 30, RAIL, None)], floor_area=True),
                      T('Housing for low-income residents built by Bangkok, the National Housing Authority or a community-development organisation is excepted.')),
           'office': U('conditional', '13(13)', 25,
                       T('Office up to 1,000 m² of operating area is allowed.'),
                       A('Office over 1,000 and up to 2,000 m² of operating area', 16, RAIL),
                       A('Office over 2,000 and up to 5,000 m² of operating area', 30, RAIL),
                       T('Office over 5,000 m² of operating area is prohibited.')),
           'hotel': U('conditional', '13(8)', 24, *hotel((80, 16, RAIL), (None, 30, RAIL), free=50)),
           'retail': U('conditional', '13(12), (18)', 25,
                       T('Trade up to 5,000 m² of operating area is allowed.'),
                       A('Trade over 5,000 and up to 10,000 m² of operating area', 30, RAIL),
                       T('Trade over 10,000 m² of operating area is prohibited.'),
                       *market((1000, 12, RAIL), (2500, 16, RAIL), (5000, 30, RAIL), cap=5000)),
           'warehouse': U('conditional', '13(15)', 25, A(STORAGE, 30)),
           'factory': amended_factory('7', 2, f'{FACTORY_ANNEX} It may have up to 500 m² of operating area. {NUISANCE}')})),
    'ย.7': dict(clause='14', page=27, far_page=29, uses=dict(
        **{'detached-house': U('allowed', '14 paragraph 2', 27),
           'row-house': U('allowed', '14 paragraph 2', 27),
           'condo': U('conditional', '14(11)', 27, B('Multifamily housing', [(10000, None, 30, RAIL, None)], floor_area=True)),
           'office': U('conditional', '14(13)', 28,
                       T('Office up to 1,000 m² of operating area is allowed.'),
                       A('Office over 1,000 and up to 10,000 m² of operating area', 16, RAIL),
                       T('Office over 10,000 m² of operating area is prohibited.')),
           'hotel': U('conditional', '14(8)', 27, *hotel((None, 16, RAIL), free=50)),
           'retail': U('conditional', '14(12), (18)', 28,
                       T('Trade up to 5,000 m² of operating area is allowed.'),
                       A('Trade over 5,000 and up to 10,000 m² of operating area', 16, RAIL),
                       A('Trade over 10,000 m² of operating area', 30, RAIL),
                       *market((1000, 12, RAIL), (2500, 16, RAIL), (5000, 30, RAIL), cap=5000)),
           'warehouse': U('conditional', '14(15)', 28, A(STORAGE, 30)),
           'factory': amended_factory('8', 2, f'{FACTORY_ANNEX} It may have up to 500 m² of operating area. {NUISANCE}')})),
    'ก.1': dict(clause='26', page=56, far_page=58, uses=dict(
        **{'detached-house': U('allowed', '26 paragraph 2', 56,
                               T('Land subdivision for housing is prohibited except for agricultural plots of at least 2.5 rai (4,000 m²).')),
           'row-house': U('prohibited', '26(11)', 57, T(f'Semi-detached houses, row houses, {ROW} and multifamily buildings are prohibited.')),
           'condo': U('prohibited', '26(11)', 57, T('Multifamily buildings are prohibited.')),
           'office': U('conditional', '26(13)', 57, T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
           'hotel': U('prohibited', '26(7)', 57, T('Hotels are prohibited.')),
           'retail': U('conditional', '26(12), (17)', 57,
                       T('Trade up to 100 m² of operating area is allowed.'),
                       A('Trade over 100 and up to 300 m² of operating area, with at least 6 m of open space in front of the building', 16),
                       T('Trade over 300 m² of operating area is prohibited.'),
                       *market((1000, 12, None), cap=1000)),
           'warehouse': U('prohibited', '26(15)', 57, T(NO_STORAGE)),
           'factory': U('conditional', '26(1)', 56,
                        T(f'{FACTORY_ANNEX} It must not be a row-room or shophouse factory and may have up to 100 m² of operating area. {NUISANCE}'))}),
        notes=[HEIGHT[:-1] + ' (clause 26 paragraph 3 item 4). Keep at least 2 m clear around buildings.']),
    'ก.2': dict(clause='27', page=59, far_page=60, uses=dict(
        **{'detached-house': U('allowed', '27 paragraph 2', 59,
                               T('Land subdivision for housing is prohibited except for detached-house plots of at least 100 square wa (400 m²).')),
           'row-house': U('prohibited', '27(12)', 59, T(f'Semi-detached houses, row houses, {ROW} and multifamily buildings are prohibited.')),
           'condo': U('prohibited', '27(12)', 59, T('Multifamily buildings are prohibited.')),
           'office': U('conditional', '27(14)', 60,
                       T('Office up to 100 m² of operating area is allowed if it is not in a row room or shophouse.'),
                       A('Office over 100 and up to 300 m² of operating area, not in a row room or shophouse', 16),
                       T('Other office is prohibited.')),
           'hotel': U('prohibited', '27(8)', 59, T('Hotels are prohibited.')),
           'retail': U('conditional', '27(13), (18)', 59,
                       T('Trade up to 100 m² of operating area is allowed if it is not in a row room or shophouse.'),
                       A('Trade over 100 and up to 300 m² of operating area, with at least 6 m of open space in front of the building', 16),
                       T('Other trade, including trade in a row room or shophouse, is prohibited.'),
                       *market((1000, 12, None), cap=1000)),
           'warehouse': U('prohibited', '27(16)', 60, T(NO_STORAGE)),
           'factory': U('conditional', '27(1)', 59, T(SIZE_ANNEX))}),
        notes=[HEIGHT[:-1] + ' (clause 27 paragraph 3 item 4). Keep at least 2 m clear around buildings.']),
    'ก.3': dict(clause='28', page=61, far_page=63, uses=dict(
        **{'detached-house': U('allowed', '28 paragraph 2', 61,
                               T('Land subdivision for housing is prohibited except for agricultural plots of at least 2.5 rai (4,000 m²).')),
           'row-house': U('prohibited', '28(10)', 61, T(f'Semi-detached houses, row houses, {ROW} and multifamily buildings are prohibited.')),
           'condo': U('prohibited', '28(10)', 61, T('Multifamily buildings are prohibited.')),
           'office': U('conditional', '28(12)', 62, T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
           'hotel': U('prohibited', '28(6)', 61, T('Hotels are prohibited.')),
           'retail': U('conditional', '28(11), (16)', 62,
                       T('Trade up to 100 m² of operating area is allowed.'),
                       A('Trade over 100 and up to 300 m² of operating area, with at least 6 m of open space in front of the building', 16),
                       T('Trade over 300 m² of operating area is prohibited.'),
                       *market((1000, 12, None), cap=1000)),
           'warehouse': U('prohibited', '28(14)', 62, T(NO_STORAGE)),
           'factory': U('conditional', '28(1)', 61,
                        T(f'{FACTORY_ANNEX} It must not be a row-room or shophouse factory and may have up to 100 m² of operating area. {NUISANCE}'))}),
        notes=[HEIGHT[:-1] + ' (clause 28 paragraph 3 item 4). Keep at least 2 m clear around buildings.']),
    'ก.4': dict(clause='29', page=63, far_page=65, uses=dict(
        **{'detached-house': U('allowed', '29 paragraph 2', 63,
                               T('Land subdivision for housing is prohibited except for detached-house plots of at least 100 square wa (400 m²).')),
           'row-house': U('prohibited', '29(10)', 64, T(f'Semi-detached houses, row houses, {ROW} and multifamily buildings are prohibited.')),
           'condo': U('prohibited', '29(10)', 64, T('Multifamily buildings are prohibited.')),
           'office': U('conditional', '29(12)', 64, T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
           'hotel': U('prohibited', '29(6)', 64, T('Hotels are prohibited.')),
           'retail': U('conditional', '29(11), (16)', 64,
                       T('Trade up to 100 m² of operating area is allowed.'),
                       A('Trade over 100 and up to 300 m² of operating area', 16),
                       A('Trade over 300 and up to 500 m² of operating area', 30),
                       T('Trade over 500 m² of operating area is prohibited.'),
                       *market((1000, 12, None), (2500, 16, None), (None, 30, None))),
           'warehouse': U('conditional', '29(14)', 65, A(STORAGE, 30)),
           'factory': amended_factory('17', 4, f'{FACTORY_ANNEX} It must not be a row-room or shophouse factory and may have up to 100 m² of operating area, or up to 500 m² if it serves the agricultural industry. {NUISANCE}',
                                      T(f'{RD_FACTORY} up to 500 m² of operating area. {NUISANCE}'))}),
        notes=[HEIGHT[:-1] + ' (clause 29 paragraph 3 item 4). Keep at least 2 m clear around buildings.']),
    'ก.5': dict(clause='30', page=66, far_page=68, uses=dict(
        **{'detached-house': U('allowed', '30 paragraph 2', 66),
           'row-house': U('allowed', '30 paragraph 2', 66),
           'condo': U('conditional', '30(9)', 67,
                      T('Multifamily housing is allowed only up to 1,000 m² of total building floor area and within 500 m of a higher-education institution. Other multifamily housing is prohibited.', floor=1000)),
           'office': U('conditional', '30(11)', 67,
                       T('Office up to 100 m² of operating area is allowed.'),
                       A('Office over 100 and up to 300 m² of operating area', 12),
                       T('Office over 300 m² of operating area is prohibited.')),
           'hotel': U('prohibited', '30(6)', 66, T('Hotels are prohibited.')),
           'retail': U('conditional', '30(10), (15)', 67,
                       T('Trade up to 300 m² of operating area is allowed.'),
                       A('Trade over 300 and up to 500 m² of operating area', 16),
                       A('Trade over 500 and up to 1,000 m² of operating area', 30),
                       T('Trade over 1,000 m² of operating area is prohibited.'),
                       *market((1000, 12, None), (2500, 16, None), (None, 30, None))),
           'warehouse': U('conditional', '30(13)', 67, A(STORAGE, 30)),
           'factory': amended_factory('18', 5, f'{FACTORY_ANNEX} It may have up to 100 m² of operating area, or up to 500 m² if it serves the agricultural industry. {NUISANCE}',
                                      T(f'{RD_FACTORY} up to 500 m² of operating area. {NUISANCE}'))}),
        notes=[HEIGHT[:-1] + ' (clause 30 paragraph 3 item 4). Keep at least 2 m clear around buildings.']),
}

# ---- Second batch of 2013 codes: พ.1, พ.2, อ.1, อ.2, อ.3, ศ.1, ศ.2 (read from plan.pdf, Gazette pages 36-72) ----
ANNEX_ONLY = 'All factories are prohibited except the types, kinds and classes the plan annex lists for this zone.'
NO_DETACHED_FAR = ('The FAR and OSR below apply to all uses except detached and semi-detached houses '
                   '(clause {clause}, p. {page}).')

OPERATIVE.update({
    'พ.1': dict(clause='18', page=37, far_page=40, uses={
        'detached-house': U('allowed', '18 paragraph 2', 37),
        'row-house': U('allowed', '18 paragraph 2', 37),
        'condo': U('conditional', '18(9)', 38,
                   T('Multifamily housing is allowed up to 5,000 m² of total building floor area. Larger buildings are prohibited.', floor=5000)),
        'office': U('conditional', '18(11)', 38,
                    B('Office', [(5000, 10000, 16, RAIL, None)], hard_cap=True)),
        'hotel': U('conditional', '18(8)', 38, *hotel((None, 16, RAIL), free=80)),
        'retail': U('conditional', '18(10), (16) at p. 39', 38,
                    B('Trade', [(5000, 10000, 16, RAIL, None)], hard_cap=True),
                    B('Market', [(1000, 2500, 16, RAIL, None), (2500, 5000, 30, RAIL, None)], hard_cap=True)),
        'warehouse': U('conditional', '18(13)', 39, A(STORAGE, 30)),
        'factory': amended_factory('12', 3, f'{FACTORY_ANNEX} It may have up to 500 m² of operating area. {NUISANCE}')}),
    'พ.2': dict(clause='19', page=40, far_page=43, uses={
        'detached-house': U('allowed', '19 paragraph 2', 40),
        'row-house': U('allowed', '19 paragraph 2', 40),
        'condo': U('conditional', '19(9)', 41,
                   B('Multifamily housing', [(5000, 10000, 16, RAIL, None), (10000, None, 30, RAIL, None)], floor_area=True)),
        'office': U('conditional', '19(11)', 41,
                    B('Office', [(5000, 10000, 16, RAIL, None), (10000, None, 30, RAIL, None)])),
        'hotel': U('conditional', '19(8)', 41, *hotel((None, 16, RAIL), free=80)),
        'retail': U('conditional', '19(10), (16) at p. 42', 41,
                    B('Trade', [(5000, 10000, 16, RAIL, None), (10000, None, 30, RAIL, None)]),
                    B('Market', [(1000, 2500, 16, RAIL, None), (2500, 5000, 30, RAIL, None)], hard_cap=True)),
        'warehouse': U('conditional', '19(13)', 41, A(STORAGE, 30)),
        'factory': amended_factory('13', 3, f'{FACTORY_ANNEX} It may have up to 500 m² of operating area. {NUISANCE}')}),
    'อ.1': dict(clause='23', page=51, far_page=52, uses={
        'detached-house': U('allowed', '23 paragraph 2', 51),
        'row-house': U('allowed', '23 paragraph 2', 51),
        'condo': U('conditional', '23(11)', 51,
                   T('Multifamily housing is allowed up to 2,000 m² of total building floor area. Larger buildings are prohibited.', floor=2000)),
        'office': U('conditional', '23(13)', 51,
                    T('Office up to 500 m² of operating area is allowed. Office over 500 m² of operating area is prohibited.')),
        'hotel': U('prohibited', '23(8)', 51, T('Hotels are prohibited.')),
        'retail': U('conditional', '23(12), (20) at p. 52', 51,
                    T('Trade up to 300 m² of operating area is allowed.'),
                    A('Trade over 300 and up to 500 m² of operating area', 16),
                    A('Trade over 500 and up to 1,000 m² of operating area', 30),
                    T('Trade over 1,000 m² of operating area is prohibited.'),
                    T('Markets are prohibited.')),
        'warehouse': U('allowed', '23 paragraph 2', 51, T('Goods storage is not in the list of prohibited uses.')),
        'factory': U('conditional', '23(1)', 51, T(ANNEX_ONLY), T(STATE_WATER))},
        notes=[NO_DETACHED_FAR.format(clause=23, page=52)]),
    'อ.2': dict(clause='24', page=52, far_page=54, uses={
        'detached-house': U('allowed', '24 paragraph 2', 53),
        'row-house': U('allowed', '24 paragraph 2', 53),
        'condo': U('conditional', '24(11)', 53,
                   T('Multifamily housing is allowed up to 2,000 m² of total building floor area. Larger buildings are prohibited.', floor=2000)),
        'office': U('conditional', '24(13)', 53,
                    T('Office up to 500 m² of operating area is allowed. Office over 500 m² of operating area is prohibited.')),
        'hotel': U('prohibited', '24(8)', 53, T('Hotels are prohibited.')),
        'retail': U('conditional', '24(12), (20) at p. 54', 53,
                    T('Trade up to 300 m² of operating area is allowed. Trade over 300 m² of operating area is prohibited.'),
                    T('Markets are prohibited.')),
        'warehouse': U('allowed', '24 paragraph 2', 53, T('Goods storage is not in the list of prohibited uses.')),
        'factory': U('conditional', '24(1)', 53, T(ANNEX_ONLY), T(STATE_WATER))}),
    'อ.3': dict(clause='25', page=54, far_page=56, uses={
        'detached-house': U('allowed', '25 paragraph 2', 55),
        'row-house': U('allowed', '25 paragraph 2', 55),
        'condo': U('conditional', '25(11)', 55,
                   T('Multifamily housing is allowed up to 1,000 m² of total building floor area. Larger buildings are prohibited.', floor=1000)),
        'office': U('conditional', '25(13)', 55,
                    T('Office up to 300 m² of operating area is allowed. Office over 300 m² of operating area is prohibited.')),
        'hotel': U('prohibited', '25(8)', 55, T('Hotels are prohibited.')),
        'retail': U('conditional', '25(12), (20)', 55,
                    T('Trade up to 300 m² of operating area is allowed. Trade over 300 m² of operating area is prohibited.'),
                    T('Markets are prohibited.')),
        'warehouse': U('allowed', '25 paragraph 2', 55, T('Goods storage is not in the list of prohibited uses. The zone is for warehouses.')),
        'factory': U('conditional', '25(1)', 54, T(f'{ANNEX_ONLY} It may have up to 500 m² of operating area.'))}),
    'ศ.1': dict(clause='31', page=68, far_page=70, uses={
        'detached-house': U('allowed', '31 paragraph 2', 69),
        'row-house': U('allowed', '31 paragraph 2', 69),
        'condo': U('conditional', '31(11)', 69,
                   T('Multifamily housing is allowed up to 1,000 m² of total building floor area. Larger buildings are prohibited.', floor=1000)),
        'office': U('conditional', '31(13)', 69,
                    T('Office up to 1,000 m² of operating area is allowed. Office over 1,000 m² of operating area is prohibited.')),
        'hotel': U('conditional', '31(8)', 69, *hotel(free=50, cap=50)),
        'retail': U('conditional', '31(12), (18)', 69,
                    T('Trade up to 1,000 m² of operating area is allowed. Trade over 1,000 m² of operating area is prohibited.'),
                    A('Market up to 1,000 m² of operating area', 12),
                    T('Market over 1,000 m² of operating area is prohibited.')),
        'warehouse': U('prohibited', '31(15)', 69, T(NO_STORAGE)),
        'factory': U('prohibited', '31(1)', 69, T('All factories are prohibited.'))},
        notes=[NO_DETACHED_FAR.format(clause=31, page=70)]),
    'ศ.2': dict(clause='32', page=70, far_page=72, uses={
        'detached-house': U('allowed', '32 paragraph 2', 70),
        'row-house': U('allowed', '32 paragraph 2', 70),
        'condo': U('conditional', '32(11)', 71,
                   T('Multifamily housing is allowed up to 1,000 m² of total building floor area. Larger buildings are prohibited.', floor=1000)),
        'office': U('conditional', '32(13)', 71,
                    T('Office up to 5,000 m² of operating area is allowed.'),
                    A('Office over 5,000 and up to 10,000 m² of operating area', 16),
                    T('Office over 10,000 m² of operating area is prohibited.')),
        'hotel': U('conditional', '32(8)', 71, *hotel(free=80, cap=80)),
        'retail': U('conditional', '32(12), (18)', 71,
                    T('Trade up to 1,000 m² of operating area is allowed.'),
                    A('Trade over 1,000 and up to 2,000 m² of operating area', 16),
                    T('Trade over 2,000 m² of operating area is prohibited.'),
                    A('Market up to 1,000 m² of operating area', 12),
                    T('Market over 1,000 m² of operating area is prohibited.')),
        'warehouse': U('prohibited', '32(15)', 71, T(NO_STORAGE)),
        'factory': U('prohibited', '32(1)', 70, T('All factories are prohibited.'))},
        notes=[NO_DETACHED_FAR.format(clause=32, page=72)]),
})



# ---- 90-day draft (2568). Pages are the printed page numbers of draft-land-use.pdf. ----
DRAFT_FACTORY = 'The factory type must appear in the draft factory schedule.'
DRAFT_RD_FACTORY = ('Class 1 and class 2 factories mainly for education, research, design, testing, improvement and '
                    'development of products or technology are also allowed up to 500 m² of operating area.')
DRAFT_HOUSING_EXCEPTION = ('A dormitory within 1 km of a higher-education institution is excepted. Housing for low-income '
                           'residents run by Bangkok, the National Housing Authority or a community-development organisation is excepted.')
DRAFT_SUBDIVISION = ('Land subdivision is prohibited except for agricultural plots of at least 2.5 rai (4,000 m²) '
                     'and detached-house plots of at least 100 square wa (400 m²).')
DRAFT_SUBDIVISION_AGRI = 'Land subdivision is prohibited except for agricultural plots of at least 2.5 rai (4,000 m²).'


def draft_trade(*tiers, free, row_free=False):
    """Trade tiers (up_to, road, station). free is the m² that needs no road."""
    rules, lower = [T(f'Trade up to {free:,} m² of operating area is allowed.')], free
    for upper, road, station in tiers:
        rules.append(A(f'Trade over {lower:,} and up to {upper:,} m² of operating area', road, station, interchange=True))
        lower = upper
    return rules


def draft_warehouse(page_clause, page):
    return U('conditional', page_clause, page,
             T('A goods warehouse up to 1,000 m² of operating area requires a qualifying public road at least 16 m wide and a 12 m setback from the access-side plot boundary.', road=16),
             T('A goods warehouse over 1,000 m² of operating area requires a qualifying public road at least 30 m wide and a 20 m setback from the access-side plot boundary.', road=30))


def draft_office(label, *tiers, free, cap=None):
    rules, lower = [T(f'{label} up to {free:,} m² of operating area is allowed.')], free
    for upper, road, station in tiers:
        rules.append(A(f'{label} over {lower:,} and up to {upper:,} m² of operating area', road, station, interchange=True))
        lower = upper
    if cap:
        rules.append(T(f'{label} over {cap:,} m² of operating area is prohibited.'))
    return rules


DRAFT_LEGAL = {
    'ก.1': ('Rural and agricultural', 1, 50, '32', 102),
    'ก.2': ('Rural and agricultural', 1.5, 40, '33', 106),
    'อก.': ('Rural and agricultural conservation', 0.5, 125, '34', 108),
}

DRAFT = {
    'ก.1': dict(uses={
        'detached-house': U('allowed', '32(9)', 100, T(DRAFT_SUBDIVISION)),
        'row-house': U('conditional', '32(10)', 100,
                       T('Row rooms and shophouses are prohibited.'), T(DRAFT_HOUSING_EXCEPTION)),
        'condo': U('conditional', '32(10)', 100, T('Multifamily buildings are prohibited.'), T(DRAFT_HOUSING_EXCEPTION)),
        'office': U('conditional', '32(12)', 100,
                    T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
        'hotel': U('prohibited', '32(6)', 100, T('Hotels are prohibited.')),
        'retail': U('conditional', '32(11), (19)', 100,
                    *draft_trade((300, 16, 650), (500, 20, 500), free=100),
                    T('Other trade over 500 m² of operating area, and trade in a row room or shophouse, is prohibited.'),
                    *market((1000, 12, 800), (2500, 16, 650), (5000, 20, 500), (None, 30, 500), draft=True)),
        'warehouse': draft_warehouse('32(14)', 100),
        'factory': U('conditional', '32(1)', 99,
                     T(f'{DRAFT_FACTORY} It must not be a row-room or shophouse factory. Operating area may be up to 100 m², or 500 m² for agricultural-industry factories.'),
                     T(DRAFT_RD_FACTORY))},
        notes=['Keep at least 2 m clear around buildings. Height may be at most 12 m (clause 32 paragraph 3 items 3 and 4).']),
    'ก.2': dict(uses={
        'detached-house': U('allowed', '33 paragraph 2', 103),
        'row-house': U('allowed', '33 paragraph 2', 103),
        'condo': U('conditional', '33(9)', 103,
                   T('Multifamily housing is allowed up to 1,000 m² of total floor area in one building. Larger buildings are prohibited.', floor=1000),
                   T(DRAFT_HOUSING_EXCEPTION)),
        'office': U('conditional', '33(11)', 104,
                    *draft_office('Office', (500, 16, 800), (1000, 16, 650), free=300, cap=1000)),
        'hotel': U('conditional', '33(6)', 103, *hotel((20, 12, 800), (50, 16, 650), cap=50, draft=True)),
        'retail': U('conditional', '33(10), (18)', 103,
                    *draft_trade((500, 12, 800), (1000, 16, 650), free=300),
                    T('Trade over 1,000 m² of operating area is prohibited.'),
                    *market((1000, 12, 800), (2500, 16, 650), (5000, 20, 500), (None, 30, 500), draft=True)),
        'warehouse': draft_warehouse('33(13)', 104),
        'factory': U('conditional', '33(1)', 103,
                     T(f'{DRAFT_FACTORY} Operating area may be up to 100 m², or 500 m² for agricultural-industry factories.'),
                     T(DRAFT_RD_FACTORY))}),
    'อก.': dict(uses={
        'detached-house': U('allowed', '34(10)', 107, T(DRAFT_SUBDIVISION_AGRI)),
        'row-house': U('prohibited', '34(11)', 107, T('Semi-detached houses, row houses, row rooms and shophouses are prohibited.')),
        'condo': U('conditional', '34(11)', 107,
                   T('Multifamily buildings are prohibited, except a dormitory within 1 km of a higher-education institution.')),
        'office': U('conditional', '34(13)', 107,
                    T('Office is allowed up to 100 m² of operating area if it is not in a row room or shophouse. Other office is prohibited.')),
        'hotel': U('prohibited', '34(7)', 107, T('Hotels are prohibited.')),
        'retail': U('conditional', '34(12), (20)', 107,
                    T('Trade up to 100 m² of operating area is allowed if it is not in a row room or shophouse.'),
                    A('Trade over 100 and up to 300 m² of operating area, with at least 6 m of open space in front of the building', 16, 650, interchange=True),
                    T('Other trade, including trade in a row room or shophouse, is prohibited.'),
                    A('Market up to 1,000 m² of operating area', 12, 800),
                    T('Market over 1,000 m² of operating area is prohibited.')),
        'warehouse': U('prohibited', '34(15)–(16)', 107, T('Goods warehouses and goods transport depots are prohibited. Parcel receiving stations are a separate use.')),
        'factory': U('conditional', '34(1)', 106,
                     T(f'{DRAFT_FACTORY} It must not be a row-room or shophouse factory and may have up to 100 m² of operating area.'))},
        notes=['Height may be at most 12 m (clause 34 paragraph 3 item 4).']),
}


# ---- Second batch of draft codes. Printed page = PDF page of draft-land-use.pdf. ----
D_RD_OFFICE = RD_OFFICE
D_ROW_OFFICE = 'Office in a row room or shophouse'
D_ROW_TRADE = 'Trade in a row room or shophouse'


def d_warehouse_storage(clause, page, tiers, cap):
    """Goods storage warehouse (clause item คลังเก็บสินค้า). tiers: (upper_m2, road, setback)."""
    rules, lower = [], 0
    for upper, road, setback in tiers:
        span = f'up to {upper:,} m²' if lower == 0 else f'over {lower:,} and up to {upper:,} m²'
        rules.append(T(f'A goods storage warehouse {span} of operating area requires a qualifying public road at least {road} m wide '
                       f'and a {setback} m setback from the access-side plot boundary.', road=road))
        lower = upper
    rules.append(T(f'Goods storage warehouses over {cap:,} m² of operating area are prohibited.'))
    return rules


DRAFT_LEGAL.update({
    'ย.4': ('Low-density residential', 2.5, 15, '9', 21),
})

DRAFT.update({
    'ย.4': dict(uses={
        'detached-house': U('allowed', '9 paragraph 2', 18),
        'row-house': U('allowed', '9 paragraph 2', 18),
        'condo': U('conditional', '9(11)', 18,
                   B('Multifamily housing', [(1000, 5000, 20, 500, None), (5000, 10000, 30, 500, None)],
                     floor_area=True, draft=True, hard_cap=True)),
        'office': U('conditional', '9(13)', 19,
                    A(D_ROW_OFFICE, 12, 800, interchange=True),
                    *draft_office('Office', (1000, 16, 650), free=300, cap=1000),
                    A(f'{D_RD_OFFICE}, up to 2,000 m² of operating area', 16, 650, interchange=True)),
        'hotel': U('conditional', '9(8)', 18, *hotel((20, 12, 800), (50, 16, 650), (80, 20, 500), cap=80, draft=True)),
        'retail': U('conditional', '9(12), (20) at p. 20', 19,
                    A(D_ROW_TRADE, 12, 800, interchange=True),
                    *draft_trade((500, 16, 650), (1000, 20, 500), free=300),
                    T('Trade over 1,000 m² of operating area is prohibited.'),
                    *market((1000, 12, 800), (2500, 16, 650), (5000, 20, 500), (None, 30, 500), draft=True)),
        'warehouse': U('conditional', '9(15)–(16)', 20,
                       *d_warehouse_storage('9(15)', 20, [(1000, 16, 12), (5000, 30, 20)], 5000),
                       T('A freight transport warehouse up to 1,000 m² of operating area requires a qualifying public road at least 30 m wide and a 20 m setback from the access-side plot boundary. Larger ones are prohibited.', road=30)),
        'factory': U('conditional', '9(1)', 18,
                     T(f'{DRAFT_FACTORY} Operating area may be up to 300 m².'),
                     T(DRAFT_RD_FACTORY))}),
})


def d_wh(name, tiers, cap):
    """Warehouse tiers (upper_m2, road, setback). Above cap is prohibited."""
    return d_warehouse_storage(None, None, tiers, cap)[:-1] + [T(f'{name[0].upper() + name[1:]}s over {cap:,} m² of operating area are prohibited.')] \
        if name == 'goods storage warehouse' else _d_freight(name, tiers, cap)


def _d_freight(name, tiers, cap):
    rules, lower = [], 0
    for upper, road, setback in tiers:
        span = f'up to {upper:,} m²' if lower == 0 else f'over {lower:,} and up to {upper:,} m²'
        rules.append(T(f'A {name} {span} of operating area requires a qualifying public road at least {road} m wide '
                       f'and a {setback} m setback from the access-side plot boundary.', road=road))
        lower = upper
    rules.append(T(f'A {name} over {cap:,} m² of operating area is prohibited.'))
    return rules


STORE_STD = [(1000, 16, 12), (5000, 30, 20)]
DM_MARKET = market((1000, 12, 800), (2500, 16, 650), (5000, 20, 500), draft=True, cap=5000)


def res_uses(c, pg, it, *, factory, hotel_rules, condo, trade, office, warehouse, market_rules, detached=None, row=None):
    """Draft residential zone uses. c clause, pg page dict, it item-number dict."""
    return {
        'detached-house': detached or U('allowed', f'{c} paragraph 2', pg['first']),
        'row-house': row or U('allowed', f'{c} paragraph 2', pg['first']),
        'condo': U('conditional', f'{c}({it["condo"]})', pg['condo'], *condo),
        'office': U('conditional', f'{c}({it["office"]})', pg['office'], *office),
        'hotel': U('conditional', f'{c}({it["hotel"]})', pg['hotel'], *hotel_rules),
        'retail': U('conditional', f'{c}({it["trade"]}), ({it["market"]}) at p. {pg["market"]}', pg['trade'],
                    *trade, *market_rules),
        'warehouse': U('conditional', f'{c}({it["wh"]})–({it["wh"] + 1})', pg['wh'], *warehouse),
        'factory': U('conditional', f'{c}(1)', pg['first'], *factory),
    }


IT = dict(hotel=8, condo=11, trade=12, office=13, wh=15, market=22)
F300 = [T(f'{DRAFT_FACTORY} Operating area may be up to 300 m².'), T(DRAFT_RD_FACTORY)]
F500 = [T(f'{DRAFT_FACTORY} Operating area may be up to 500 m².')]
RD_OFF = lambda size, road, station: A(f'{D_RD_OFFICE}, up to {size:,} m² of operating area', road, station, interchange=True)
WH_STD = [*d_wh('goods storage warehouse', STORE_STD, 5000),
          *d_wh('freight transport warehouse', STORE_STD, 5000)]

DRAFT_LEGAL.update({
    'ย.5': ('Low-density residential', 3, 12.5, '10', 26),
    'ย.6': ('Medium-density residential', 3.5, 10, '11', 30),
    'ย.7': ('Medium-density residential', 4, 9, '12', 34),
    'ย.8': ('Medium-density residential', 4.5, 8.5, '13', 39),
})

DRAFT.update({
    'ย.5': dict(uses=res_uses('10', dict(first=22, hotel=22, condo=23, trade=23, office=23, wh=24, market=24),
                              dict(hotel=8, condo=11, trade=12, office=13, wh=15, market=20),
                              factory=F300,
                              hotel_rules=hotel((50, 12, 800), (80, 16, 650), (None, 20, 500), draft=True),
                              condo=[B('Multifamily housing', [(2000, 10000, 20, 500, None)], floor_area=True, draft=True, hard_cap=True)],
                              trade=[B('Trade', [(1000, 5000, 16, 650, None), (5000, 10000, 20, 500, None)], draft=True, hard_cap=True)],
                              office=[B('Office', [(300, 500, 12, 800, None), (500, 2000, 16, 650, None), (2000, 5000, 20, 500, None)],
                                        draft=True, hard_cap=True),
                                      RD_OFF(1000, 12, 800), RD_OFF(5000, 16, 650)],
                              warehouse=[*d_wh('goods storage warehouse', STORE_STD, 5000),
                                         *d_wh('freight transport warehouse', [(1000, 30, 20)], 1000)],
                              market_rules=market((1000, 12, 800), (2500, 16, 650), (5000, 20, 500), (None, 30, 500), draft=True))),
    'ย.6': dict(uses=res_uses('11', dict(first=26, hotel=26, condo=27, trade=27, office=27, wh=28, market=29), IT,
                              factory=F500,
                              hotel_rules=hotel((80, 16, 650), (None, 20, 500), free=50, draft=True),
                              condo=[B('Multifamily housing', [(10000, 30000, 20, 500, None)], floor_area=True, draft=True, hard_cap=True)],
                              trade=[B('Trade', [(2000, 5000, 16, 650, None), (5000, 30000, 20, 500, None)], draft=True, hard_cap=True)],
                              office=[B('Office', [(300, 500, 12, 800, None), (500, 2000, 16, 650, None), (2000, 10000, 20, 500, None),
                                                   (10000, 30000, 30, 500, None)], draft=True, hard_cap=True)],
                              warehouse=WH_STD, market_rules=DM_MARKET)),
    'ย.7': dict(uses=res_uses('12', dict(first=30, hotel=31, condo=31, trade=31, office=31, wh=32, market=33), IT,
                              factory=F500,
                              hotel_rules=hotel((80, 16, 650), (None, 20, 500), free=50, draft=True),
                              condo=[B('Multifamily housing', [(10000, 30000, 20, 500, None)], floor_area=True, draft=True, hard_cap=True)],
                              trade=[B('Trade', [(2000, 5000, 16, 650, None), (5000, 30000, 20, 500, None)], draft=True, hard_cap=True)],
                              office=[B('Office', [(300, 1000, 12, 800, None), (1000, 2000, 16, 650, None), (2000, 10000, 20, 500, None),
                                                   (10000, 30000, 30, 500, None)], draft=True, hard_cap=True)],
                              warehouse=WH_STD, market_rules=DM_MARKET)),
    'ย.8': dict(uses=res_uses('13', dict(first=34, hotel=35, condo=35, trade=36, office=36, wh=36, market=37), IT,
                              factory=F500,
                              hotel_rules=[T('A hotel with up to 50 guest rooms is allowed.'),
                                           A('A hotel with more than 50 and up to 80 guest rooms', 16, 650, interchange=True, pier_road=12),
                                           A('A hotel with more than 80 guest rooms', 20, 500, interchange=True, pier_road=16)],
                              condo=[B('Multifamily housing', [(10000, 30000, 20, 500, 16)], floor_area=True, draft=True, hard_cap=True)],
                              trade=[B('Trade', [(5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)], draft=True, hard_cap=True)],
                              office=[B('Office', [(1000, 2000, 16, 650, None), (2000, 10000, 20, 500, None), (10000, 30000, 30, 500, None)],
                                        draft=True, hard_cap=True)],
                              warehouse=WH_STD,
                              market_rules=[A('Market up to 1,000 m² of operating area', 12, 800, interchange=True, pier_road=12),
                                            A('Market over 1,000 and up to 2,500 m² of operating area', 16, 650, interchange=True, pier_road=12),
                                            A('Market over 2,500 and up to 5,000 m² of operating area', 20, 500, interchange=True, pier_road=16),
                                            T('Market over 5,000 m² of operating area is prohibited.')])),
})

DRAFT_LEGAL.update({
    'ย.9': ('Medium-density residential', 5, 8, '14', 43),
    'ย.10': ('Medium-density residential', 5.5, 7.5, '15', 47),
})

DRAFT.update({
    'ย.9': dict(uses=res_uses('14', dict(first=39, hotel=40, condo=40, trade=40, office=40, wh=41, market=42), IT,
                              factory=F500,
                              hotel_rules=[T('A hotel with up to 50 guest rooms is allowed.'),
                                           A('A hotel with more than 50 guest rooms', 16, 650, interchange=True, pier_road=12)],
                              condo=[B('Multifamily housing', [(10000, 30000, 20, 500, 16)], floor_area=True, draft=True, hard_cap=True)],
                              trade=[B('Trade', [(5000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)], draft=True, hard_cap=True)],
                              office=[B('Office', [(1000, 10000, 16, 650, 12), (10000, 30000, 20, 500, 16)], draft=True, hard_cap=True)],
                              warehouse=WH_STD,
                              market_rules=[A('Market up to 1,000 m² of operating area', 12, 800, interchange=True, pier_road=12),
                                            A('Market over 1,000 and up to 2,500 m² of operating area', 16, 650, interchange=True, pier_road=12),
                                            A('Market over 2,500 and up to 5,000 m² of operating area', 20, 500, interchange=True, pier_road=16),
                                            T('Market over 5,000 m² of operating area is prohibited.')])),
    'ย.10': dict(uses=res_uses('15', dict(first=44, hotel=44, condo=44, trade=45, office=45, wh=45, market=46), IT,
                               factory=F500,
                               hotel_rules=[T('A hotel with up to 50 guest rooms is allowed.'),
                                            A('A hotel with more than 50 guest rooms', 16, 650, interchange=True)],
                               condo=[B('Multifamily housing', [(10000, 30000, 20, 500, None)], floor_area=True, draft=True, hard_cap=True)],
                               trade=[B('Trade', [(5000, 10000, 16, 650, None), (10000, 30000, 20, 500, None)], draft=True, hard_cap=True)],
                               office=[B('Office', [(1000, 10000, 16, 650, None), (10000, 30000, 20, 500, None)], draft=True, hard_cap=True)],
                               warehouse=WH_STD, market_rules=DM_MARKET)),
})


# ---- ย.1, ย.2, ย.3 of the draft (clauses 6, 7, 8). ----
DRAFT_LEGAL.update({
    'ย.1': ('Low-density residential', 1, 50, '6', 10),
    'ย.2': ('Low-density residential', 1.5, 25, '7', 13),
    'ย.3': ('Low-density residential', 2, 20, '8', 17),
})

D_FACTORY_100 = (f'{DRAFT_FACTORY} It must not be a row-room or shophouse factory. '
                 'Operating area may be up to 100 m².')
D_ROW_OFFICE_NO = 'Office in a row room or shophouse is prohibited.'
D_ROW_TRADE_NO = 'Trade in a row room or shophouse is prohibited.'
D_SETBACK_6 = 'The building must keep at least 6 m of open space in front.'

DRAFT.update({
    'ย.1': dict(uses={
        'detached-house': U('allowed', '6(11)', 8,
                            T('Land subdivision is prohibited except for detached-house plots of at least 100 square wa (400 m²).'),
                            T('Semi-detached houses are prohibited.')),
        'row-house': U('prohibited', '6(12)', 8,
                       T('Semi-detached houses, row houses, row rooms and shophouses are prohibited.')),
        'condo': U('prohibited', '6(12)', 8, T('Multifamily buildings are prohibited.')),
        'office': U('conditional', '6(14)', 8,
                    *draft_office('Office', (300, 16, 650), free=100, cap=300), T(D_ROW_OFFICE_NO)),
        'hotel': U('prohibited', '6(8)', 8, T('Hotels are prohibited.')),
        'retail': U('conditional', '6(13), (21) at p. 9', 8,
                    *draft_trade((300, 16, 650), free=100),
                    T(f'{D_SETBACK_6} (Trade over 100 m² of operating area.)'),
                    T('Trade over 300 m² of operating area, and trade in a row room or shophouse, is prohibited.'),
                    *market((1000, 12, 800), cap=1000, draft=True)),
        'warehouse': U('prohibited', '6(16)–(17)', 9,
                       T('Goods warehouses and goods transport depots are prohibited. Parcel receiving stations are a separate use.')),
        'factory': U('conditional', '6(1)', 8, T(D_FACTORY_100))},
        notes=['Keep at least 2 m clear around buildings. Height may be at most 12 m (clause 6 paragraph 3 items 3 and 4, p. 10).']),
    'ย.2': dict(uses={
        'detached-house': U('allowed', '7(11)', 11,
                            T('Land subdivision for detached and semi-detached houses needs plots of at least 50 square wa (200 m²).')),
        'row-house': U('conditional', '7(11), (12)(ก)–(ข)', 11,
                       A('Row houses', 12, 800, interchange=True),
                       A('Row rooms and shophouses', 16, 650, interchange=True),
                       T('Land subdivision for row houses, row rooms and shophouses needs plots of at least 20 square wa (80 m²).')),
        'condo': U('conditional', '7(12)(ค)', 11,
                   A('Multifamily housing up to 1,000 m² of total floor area in one building', 20, 500, floor=1000, interchange=True),
                   T('Multifamily buildings over 1,000 m² of total floor area in one building are prohibited.')),
        'office': U('conditional', '7(14)', 12,
                    A(D_ROW_OFFICE, 16, 650, interchange=True),
                    *draft_office('Office', (300, 16, 650), free=100, cap=300),
                    RD_OFF(500, 16, 650)),
        'hotel': U('conditional', '7(8)', 11, *hotel((50, 16, 650), (80, 20, 500), cap=80, draft=True)),
        'retail': U('conditional', '7(13), (21) at p. 13', 11,
                    A(D_ROW_TRADE, 16, 650, interchange=True),
                    *draft_trade((300, 16, 650), (500, 20, 500), free=100),
                    T(f'{D_SETBACK_6} (Trade over 100 m² of operating area.)'),
                    T('Trade over 500 m² of operating area is prohibited.'),
                    *market((1000, 12, 800), cap=1000, draft=True)),
        'warehouse': U('prohibited', '7(16)–(17)', 12,
                       T('Goods warehouses and goods transport depots are prohibited. Parcel receiving stations are a separate use.')),
        'factory': U('conditional', '7(1)', 10,
                     T(D_FACTORY_100),
                     T('Class 1 and class 2 factories mainly for education, research, design, testing, improvement and '
                       'development of products or technology are also allowed up to 300 m² of operating area.'))},
        notes=['Keep at least 2 m clear around buildings (detached houses: 2 m front and back, 1 m each side; row rooms and shophouses: 6 m in front). '
               'Height may be at most 12 m (clause 7 paragraph 3 items 3 and 4, p. 14).']),
    'ย.3': dict(uses={
        'detached-house': U('allowed', '8(11)', 15,
                            T('Land subdivision for detached and semi-detached houses needs plots of at least 50 square wa (200 m²).')),
        'row-house': U('conditional', '8(11), (12)(ก)', 15,
                       T('Row houses are allowed.'),
                       A('Row rooms and shophouses', 12, 800, interchange=True),
                       T('Land subdivision for row houses, row rooms and shophouses needs plots of at least 20 square wa (80 m²).')),
        'condo': U('conditional', '8(12)(ข)–(ค)', 15,
                   A('Multifamily housing up to 1,000 m² of total floor area in one building', 16, 650, floor=1000, interchange=True),
                   A('Multifamily housing over 1,000 and up to 2,000 m² of total floor area in one building', 20, 500, floor=2000, interchange=True),
                   T('Multifamily buildings over 2,000 m² of total floor area in one building are prohibited.')),
        'office': U('conditional', '8(14)', 16,
                    A(D_ROW_OFFICE, 12, 800, interchange=True),
                    *draft_office('Office', (500, 16, 650), free=300, cap=500),
                    RD_OFF(1000, 16, 650)),
        'hotel': U('conditional', '8(8)', 14, *hotel((50, 16, 650), (80, 20, 500), cap=80, draft=True)),
        'retail': U('conditional', '8(13), (21) at pp. 16–17', 15,
                    A(D_ROW_TRADE, 12, 800, interchange=True),
                    *draft_trade((500, 20, 500), (1000, 30, 500), free=300),
                    T('Trade over 1,000 m² of operating area is prohibited.'),
                    *DM_MARKET),
        'warehouse': U('prohibited', '8(16)–(17)', 16,
                       T('Goods warehouses and goods transport depots are prohibited. Parcel receiving stations are a separate use.')),
        'factory': U('conditional', '8(1)', 14,
                     T(D_FACTORY_100),
                     T('Class 1 and class 2 factories mainly for education, research, design, testing, improvement and '
                       'development of products or technology are also allowed up to 300 m² of operating area.'))}),
})


# ---- ย.14 of the draft (clause 19, pp. 60-63). Housing is not restricted in this clause. ----
DRAFT_LEGAL['ย.14'] = ('High-density residential', 7.5, 5.5, '19', 63)

DRAFT['ย.14'] = dict(uses={
    'detached-house': U('allowed', '19 paragraph 2', 60),
    'row-house': U('allowed', '19 paragraph 2', 60),
    'condo': U('allowed', '19 paragraph 2', 60),
    'office': U('conditional', '19(10)', 61,
                B('Office', [(10000, 30000, 16, 650, None), (30000, None, 20, 500, None)], draft=True)),
    'hotel': U('conditional', '19(8)', 60, *hotel((None, 12, 800), free=80, draft=True)),
    'retail': U('conditional', '19(9), (19) at p. 62', 60,
                B('Trade', [(5000, 10000, 12, 800, None), (10000, 30000, 16, 650, None), (30000, None, 20, 500, None)], draft=True),
                B('Market', [(1000, 2500, 12, 800, None)], draft=True, hard_cap=True)),
    'warehouse': U('conditional', '19(12)–(13)', 61,
                   T('Goods storage warehouses are prohibited. Freight transport warehouses have the following exceptions.'),
                   *d_wh('freight transport warehouse', STORE_STD, 5000)),
    'factory': U('conditional', '19(1)', 60, *F500)})


# ---- พ.1 to พ.4 of the draft (clauses 21 to 24, pp. 67-77). Row houses and shophouses are not restricted. ----
DRAFT_LEGAL.update({
    'พ.1': ('Commercial', 3, 12.5, '21', 68),
    'พ.2': ('Commercial', 4, 10, '22', 70),
    'พ.3': ('Commercial', 5, 7.5, '23', 74),
    'พ.4': ('Commercial', 6, 6.5, '24', 77),
})

D_FLOOR_1000 = 'Multifamily housing is allowed up to 1,000 m² of total floor area in one building. Larger buildings are prohibited.'
D_FLOOR_5000 = 'Multifamily housing is allowed up to 5,000 m² of total floor area in one building. Larger buildings are prohibited.'
D_FREIGHT_ONLY = 'Goods storage warehouses are prohibited. Freight transport warehouses have the following exceptions.'
P_ALL_FACTORIES = 'All factories are prohibited.'
P_NO_WH = 'Goods warehouses and goods transport depots are prohibited. Parcel receiving stations are a separate use.'
D_MARKET_5000 = [B('Market', [(1000, 2500, 16, 650, None), (2500, 5000, 20, 500, None)], draft=True, hard_cap=True)]
D_TRADE_10K = [B('Trade', [(5000, 10000, 16, 650, None)], draft=True, hard_cap=True)]
D_OFFICE_10K = [B('Office', [(5000, 10000, 16, 650, None)], draft=True, hard_cap=True)]
D_TRADE_30K = [B('Trade', [(5000, 10000, 16, 650, None), (10000, 30000, 20, 500, None)], draft=True, hard_cap=True)]
D_OFFICE_30K = [B('Office', [(5000, 10000, 16, 650, None), (10000, 30000, 20, 500, None)], draft=True, hard_cap=True)]
D_FREIGHT_STD = [T(D_FREIGHT_ONLY), *d_wh('freight transport warehouse', STORE_STD, 5000)]

_p1 = res_uses('21', dict(first=67, hotel=67, condo=67, trade=67, office=67, wh=67, market=68), IT,
               factory=[], hotel_rules=hotel(free=50, cap=50),
               condo=[T(D_FLOOR_1000, floor=1000)],
               trade=[T('Trade up to 1,000 m² of operating area is allowed. Larger trade is prohibited.')],
               office=[T('Office up to 1,000 m² of operating area is allowed. Larger office is prohibited.')],
               warehouse=[], market_rules=market((1000, 12, None), cap=1000))
_p1['factory'] = U('prohibited', '21(1)', 67, T(P_ALL_FACTORIES))
_p1['warehouse'] = U('prohibited', '21(15)–(16)', 67, T(P_NO_WH))

_p2 = res_uses('22', dict(first=69, hotel=69, condo=69, trade=69, office=69, wh=69, market=70), IT,
               factory=[], hotel_rules=hotel(free=80, cap=80),
               condo=[T(D_FLOOR_1000, floor=1000)],
               trade=[B('Trade', [(1000, 2000, 16, None, None)], hard_cap=True)],
               office=[B('Office', [(5000, 10000, 16, None, None)], hard_cap=True)],
               warehouse=[], market_rules=market((1000, 12, None), cap=1000))
_p2['factory'] = U('prohibited', '22(1)', 69, T(P_ALL_FACTORIES))
_p2['warehouse'] = U('prohibited', '22(15)–(16)', 69, T(P_NO_WH))

IT_COM = dict(hotel=8, condo=9, trade=10, office=11, wh=13, market=20)

DRAFT.update({
    'พ.1': dict(uses=_p1),
    'พ.2': dict(uses=_p2),
    'พ.3': dict(uses=res_uses('23', dict(first=71, hotel=71, condo=71, trade=71, office=72, wh=72, market=73), IT_COM,
                              factory=F500, hotel_rules=hotel((None, 16, 650), free=80, draft=True),
                              condo=[T(D_FLOOR_5000, floor=5000)],
                              trade=D_TRADE_10K, office=D_OFFICE_10K, warehouse=D_FREIGHT_STD,
                              market_rules=D_MARKET_5000)),
    'พ.4': dict(uses=res_uses('24', dict(first=74, hotel=75, condo=75, trade=75, office=75, wh=76, market=76), IT_COM,
                              factory=F500, hotel_rules=hotel((None, 16, 650), free=80, draft=True),
                              condo=[B('Multifamily housing', [(5000, 10000, 16, 650, None), (10000, 30000, 20, 500, None)],
                                       floor_area=True, draft=True, hard_cap=True)],
                              trade=D_TRADE_30K, office=D_OFFICE_30K, warehouse=D_FREIGHT_STD,
                              market_rules=D_MARKET_5000)),
})


# ---- พ.7 (clause 27, pp. 86-89) and อ.1 to อ.3 (clauses 29 to 31, pp. 94-99) of the draft. ----
DRAFT_LEGAL.update({
    'พ.7': ('Commercial', 8, 4.5, '27', 89),
    'อ.1': ('Industrial and warehouse', 2, 20, '29', 95),
    'อ.2': ('Industrial and warehouse', 1.5, 25, '30', 97),
    'อ.3': ('Warehouse', 1, 50, '31', 99),
})

D_TYPES_ONLY = f'{DRAFT_FACTORY} The draft sets no size limit for this zone.'
D_WH_ALLOWED = 'Goods storage and freight handling are not in the list of prohibited uses.'
D_NO_MARKET = 'Markets are prohibited.'


def ind_uses(c, p, *, condo, office, trade, factory):
    """Industrial zones อ.1 to อ.3. p is a page dict (first, hotel, condo, trade, office, market)."""
    return {
        'detached-house': U('allowed', f'{c} paragraph 2', p['first']),
        'row-house': U('allowed', f'{c} paragraph 2', p['first']),
        'condo': U('conditional', f'{c}(11)', p['condo'],
                   T(f'Multifamily housing is allowed up to {condo:,} m² of total floor area in one building. Larger buildings are prohibited.', floor=condo)),
        'office': U('conditional', f'{c}(13)', p['office'],
                    T(f'Office up to {office:,} m² of operating area is allowed. Larger office is prohibited.')),
        'hotel': U('prohibited', f'{c}(8)', p['hotel'], T('Hotels are prohibited.')),
        'retail': U('conditional', f'{c}(12), (22) at p. {p["market"]}', p['trade'], *trade, T(D_NO_MARKET)),
        'warehouse': U('allowed', f'{c} paragraph 2', p['first'], T(D_WH_ALLOWED)),
        'factory': U('conditional', f'{c}(1)', p['first'], *factory),
    }


_NO_DETACHED_DRAFT = ('The FAR and OSR apply to all uses except detached and semi-detached houses '
                      '(clause {clause} paragraph 3, p. {page}).')

DRAFT.update({
    'พ.7': dict(uses=res_uses('27', dict(first=86, hotel=87, condo=87, trade=87, office=87, wh=88, market=89), IT_COM,
                              factory=[*F500, T('It must not be a row-room or shophouse factory.')],
                              hotel_rules=hotel((None, 16, 650), free=80, draft=True),
                              condo=[B('Multifamily housing', [(30000, None, 20, 500, None)], floor_area=True, draft=True)],
                              trade=[B('Trade', [(10000, 30000, 16, 650, None), (30000, None, 20, 500, None)], draft=True)],
                              office=[B('Office', [(10000, 30000, 16, 650, None), (30000, None, 20, 500, None)], draft=True)],
                              warehouse=D_FREIGHT_STD,
                              market_rules=[B('Market', [(1000, 2500, 12, 800, None)], draft=True, hard_cap=True)])),
    'อ.1': dict(uses=ind_uses('29', dict(first=94, hotel=94, condo=94, trade=94, office=94, market=95),
                              condo=2000, office=500,
                              trade=[*draft_trade((500, 16, 650), (1000, 30, None), free=300),
                                     T('Trade over 1,000 m² of operating area is prohibited.')],
                              factory=[T(D_TYPES_ONLY)]),
                notes=[_NO_DETACHED_DRAFT.format(clause=29, page=95)]),
    'อ.2': dict(uses=ind_uses('30', dict(first=96, hotel=96, condo=96, trade=96, office=96, market=97),
                              condo=2000, office=500,
                              trade=[T('Trade up to 300 m² of operating area is allowed. Larger trade is prohibited.')],
                              factory=[T(D_TYPES_ONLY)])),
    'อ.3': dict(uses=ind_uses('31', dict(first=97, hotel=98, condo=98, trade=98, office=98, market=98),
                              condo=1000, office=300,
                              trade=[T('Trade up to 300 m² of operating area is allowed. Larger trade is prohibited.')],
                              factory=[T(f'{DRAFT_FACTORY} Operating area may be up to 500 m².')])),
})
