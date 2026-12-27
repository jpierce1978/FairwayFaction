export const GAME_GUIDES = [
    {
        id: 'stroke-play',
        guideVersion: 1,
        title: 'Stroke Play',
        category: 'individual',
        shortDescription: 'Lowest total strokes wins.',
        suggestedPlayers: '1+',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'automatic-from-strokes',
        summary: 'Everyone plays their own ball and counts every stroke.',
        setup: [
            'Choose 9 or 18 holes and the tees for each player.',
            'Choose gross scoring; net requires validated handicaps.'
        ],
        howToPlay: [
            "Play each hole and enter each golfer's actual strokes.",
            'Include penalty strokes in the hole total.'
        ],
        scoring: 'Add all completed hole scores for each player. Missing holes mean an incomplete scorecard.',
        winning: 'The lowest total for the specified holes wins; agree on ties or a playoff before starting.',
        example: 'A player shoots 4, 5, 3 on three holes: total 12 strokes.',
        variations: [
            'Gross',
            'Net using validated handicaps',
            'Nine-hole and eighteen-hole competitions'
        ]
    },
    {
        id: 'modified-stableford',
        guideVersion: 1,
        title: 'Modified Stableford',
        category: 'individual',
        shortDescription: 'Earn points for your score relative to par.',
        suggestedPlayers: '1+',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'automatic-from-strokes',
        summary: 'The higher the point total, the better. This catalog includes the Saturday Golf point-table preset.',
        setup: [
            'Select a point-table preset or enter your own before the round.',
            'Choose gross points initially; net requires validated handicaps.',
            'Freeze the chosen point table for the round.'
        ],
        howToPlay: [
            'Record actual hole strokes, just as in Stroke Play.',
            'The app looks up the points for that score relative to par.'
        ],
        scoring: 'Saturday Golf preset: albatross +8, eagle +6, birdie +4, par +2, bogey 0, double -2; each additional stroke worse than bogey subtracts 2 more points.',
        winning: 'Highest total points across the agreed holes wins; an unplayed hole is not zero points.',
        example: 'On a par 4: 3 strokes = birdie = +4; 4 strokes = par = +2; 6 strokes = double bogey = -2.',
        variations: [
            'Traditional Stableford points',
            'Custom points',
            'Best-N team Stableford'
        ],
        caveat: 'Not all Modified Stableford events use the same point table.'
    },
    {
        id: 'four-ball',
        guideVersion: 1,
        title: 'Four-Ball',
        category: 'team',
        shortDescription: 'Two partners; the lower score counts on each hole.',
        suggestedPlayers: '2 per side',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'rules-dependent',
        summary: 'The official Rules of Golf partner format (Rule 23): both partners play their own ball and one score counts per hole.',
        setup: [
            'Form sides of exactly two partners.',
            'Choose match play or stroke play.',
            'Choose gross scoring; net requires validated handicaps.'
        ],
        howToPlay: [
            'Each partner plays their own ball on every hole.',
            "Enter each partner's own strokes once.",
            "The lower of the two partners' scores is the side's score for the hole."
        ],
        scoring: "Count one score per side on each hole: the lower partner score. In stroke play, add the side's hole scores; in match play, compare them hole by hole.",
        winning: 'In stroke play, the lowest side total wins. In match play, the side that wins more holes wins the match.',
        example: 'Partners score 4 and 5 on a hole: the side scores 4.',
        variations: [
            'Four-ball match play',
            'Four-ball stroke play'
        ],
        caveat: 'If your group counts two or more scores per hole, or plays teams of three or more, use Team Best Ball instead.'
    },
    {
        id: 'best-ball',
        guideVersion: 1,
        title: 'Team Best Ball / Two Low Balls',
        category: 'team',
        shortDescription: 'Each golfer plays their own ball; the best N team scores count.',
        suggestedPlayers: '2+ per team',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'automatic-from-strokes',
        summary: 'A group format where everybody plays their own ball and you choose how many scores count. It is a house variant of official Four-Ball.',
        setup: [
            'Assign golfers to teams.',
            'Choose best 1, best 2, or another valid count per hole.',
            'Choose gross or validated net scoring and decide tie handling.'
        ],
        howToPlay: [
            'Each golfer completes the hole with their own ball.',
            'Enter all individual strokes once.',
            'The app selects the chosen number of lowest eligible scores on each hole.'
        ],
        scoring: 'Sum the best N individual hole scores per team; use the same N for all teams unless the event rules explicitly specify otherwise.',
        winning: "Lowest agreed aggregate team strokes wins, subject to your competition's tie rule.",
        example: 'Four teammates score 4, 5, 6, 4 on a hole; best two balls count as 4 + 4 = 8.',
        variations: [
            'One best ball',
            'Two best balls (two low balls)',
            'Front/back separate games'
        ]
    },
    {
        id: 'scramble',
        guideVersion: 1,
        title: 'Scramble',
        category: 'team',
        shortDescription: 'Everyone plays from the selected best shot.',
        suggestedPlayers: '2–6 per team',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'rules-dependent',
        summary: 'The team chooses one shot location each turn, and everyone plays from that location.',
        setup: [
            'Set teams and decide any minimum-drive requirements.',
            'Agree whether the scorecard stores a team score or also tracks individual shots.'
        ],
        howToPlay: [
            'Everyone tees off.',
            'Select one ball position.',
            'Everyone hits their next shot from there until the hole is completed.'
        ],
        scoring: 'Record one TEAM stroke total per hole; individual stroke-play totals cannot be inferred from a scramble.',
        winning: 'Lowest team stroke total wins.',
        example: 'The team collectively completes a par-4 hole in 3 shots: team score 3.',
        variations: [
            'Two-person scramble',
            'Four-person scramble',
            'Required drives per player'
        ],
        caveat: 'A scramble needs a dedicated team scorecard, not a post-round conversion of individual stroke scores.'
    },
    {
        id: 'skins',
        guideVersion: 1,
        title: 'Skins',
        category: 'side',
        shortDescription: 'Win a hole outright to claim the skin.',
        suggestedPlayers: '2+',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'automatic-from-strokes',
        summary: 'Each hole has a skin; typically it takes a uniquely best score on the hole to win it.',
        setup: [
            'Choose gross or valid net scores.',
            'Choose carryovers or no carryovers.',
            'Agree stakes and what happens to unclaimed skins at the end.'
        ],
        howToPlay: [
            'Everyone records their own hole score.',
            'Compare eligible scores on the same hole.',
            'With carryovers, tied holes add to the next available skin.'
        ],
        scoring: "A unique lowest score takes the hole's skin(s). A tie generally carries over if configured.",
        winning: "Most awarded skins wins, or apply the group's agreed skin values.",
        example: 'Hole 1: scores 4, 4, 5 = tie, 1 skin carries. Hole 2: 3, 4, 5 = sole winner gets 2 skins.',
        variations: [
            'Carryovers',
            'No carryovers',
            'Gross or net skins',
            'Birdie-or-better requirement'
        ]
    },
    {
        id: 'nassau',
        guideVersion: 1,
        title: 'Nassau',
        category: 'side',
        shortDescription: 'Three contests: front nine, back nine, overall.',
        suggestedPlayers: '2 players or 2 sides',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'rules-dependent',
        summary: 'Three separate competitions in a single round, often scored as match play.',
        setup: [
            'Select players or teams and gross/net eligibility.',
            'Choose match-play or stroke-play Nassau.',
            'Decide tie, press and settlement rules before play.'
        ],
        howToPlay: [
            'Record normal hole scores.',
            'The app calculates front-nine, back-nine and overall standings separately.'
        ],
        scoring: 'In match-play Nassau, each hole is won, lost or halved; in stroke Nassau, compare totals for each segment.',
        winning: 'A side may win any of the three independent contests.',
        example: 'Player A wins the front nine, Player B wins the back, and the overall 18 is tied.',
        variations: [
            'Match-play Nassau',
            'Stroke-play Nassau',
            'Optional presses'
        ],
        caveat: 'Presses introduce extra wagers and require explicit rules; do not assume a universal default.'
    },
    {
        id: 'match-play',
        guideVersion: 1,
        title: 'Match Play',
        category: 'individual',
        shortDescription: 'Win holes, not the total stroke count.',
        suggestedPlayers: '2 players or 2 sides',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'rules-dependent',
        summary: 'Each hole is a separate contest; the winner goes one hole up.',
        setup: [
            'Choose singles or team match and gross/net basis.',
            'Agree concessions and halved-hole handling.'
        ],
        howToPlay: [
            'Compare sides on each hole.',
            'Record conceded holes explicitly; total-stroke data alone may not show them.'
        ],
        scoring: 'Winning a hole earns one hole up; tied holes are halved. The status is described in holes up and holes remaining.',
        winning: 'Match ends when a side leads by more holes than remain.',
        example: 'A player is 2 up with 1 hole left: the match is won 2&1.',
        variations: [
            'Singles',
            'Four-ball match play',
            'Foursomes'
        ],
        caveat: 'Concessions need explicit events; they cannot be derived reliably from completed stroke totals.'
    },
    {
        id: 'wolf',
        guideVersion: 1,
        title: 'Wolf',
        category: 'side',
        shortDescription: 'A rotating Wolf chooses a partner or plays alone.',
        suggestedPlayers: 'Usually 4',
        requiredInputs: [
            'hole-strokes',
            'partner-choices'
        ],
        calculationMode: 'needs-extra-input',
        summary: 'The Wolf rotates each hole; partnership decisions change the scoring.',
        setup: [
            'Set the Wolf rotation order.',
            'Agree when partners must be selected, Lone Wolf rules and points.'
        ],
        howToPlay: [
            'Before the applicable deadline the Wolf chooses a partner or goes alone.',
            "Play the hole and record each player's strokes.",
            "Calculate the agreed win/loss points from that hole's chosen teams."
        ],
        scoring: "Points depend on partner choice and the variant's win/loss schedule.",
        winning: 'Highest accumulated points after the agreed holes wins.',
        example: 'Wolf chooses Player B, forming a 2-vs-2 contest on that hole; the winning side earns points under the selected rules.',
        variations: [
            'Lone Wolf',
            'Blind Wolf',
            'Different point schedules'
        ],
        caveat: 'Partnership choices must be recorded as additional game events, not guessed from strokes.'
    },
    {
        id: 'bingo-bango-bongo',
        guideVersion: 1,
        title: 'Bingo Bango Bongo',
        category: 'side',
        shortDescription: 'Points for reaching green first, closest, and holing out first.',
        suggestedPlayers: '2+',
        requiredInputs: [
            'hole-events'
        ],
        calculationMode: 'needs-extra-input',
        summary: 'A points game based on three achievements rather than just final hole scores.',
        setup: [
            'Agree the rules for honors, playing order, ties and point values.'
        ],
        howToPlay: [
            'Record who is first on the green (Bingo).',
            'Record who is closest to the hole once all balls are on the green (Bango).',
            'Record who holes out first (Bongo).'
        ],
        scoring: 'Award the configured points for each achievement, including tie rules.',
        winning: 'Highest event-point total wins.',
        example: 'Three different golfers each earn one point for Bingo, Bango and Bongo on a hole.',
        variations: [
            'Gross points',
            'Agreed point adjustments',
            'Alternative tie rules'
        ],
        caveat: 'Requires on-course event entry; ordinary stroke totals cannot determine these awards.'
    },
    {
        id: 'vegas',
        guideVersion: 1,
        title: 'Vegas',
        category: 'team',
        shortDescription: "Pair a two-person team's hole scores into a two-digit number.",
        suggestedPlayers: '4 (two teams of 2)',
        requiredInputs: [
            'hole-strokes'
        ],
        calculationMode: 'rules-dependent',
        summary: "Each team's two scores become a number, usually with the lower score first.",
        setup: [
            'Create two-person teams.',
            'Agree reversal/flip rules, point difference and settlement caps.'
        ],
        howToPlay: [
            'Both partners play their own ball.',
            'Each records their hole score.',
            'Combine the two scores according to the chosen digit-order variant.'
        ],
        scoring: 'For the common lower-digit-first variant, scores 4 and 5 form 45; scores 5 and 6 form 56. Difference: 11 points.',
        winning: 'The side with the lower total combined number (or higher awarded difference) wins under the agreed format.',
        example: 'Team A: 4,5 → 45. Team B: 5,6 → 56. Team A wins the hole by 11 points.',
        variations: [
            'Birdie flip',
            'Maximum score cap',
            'Different points per difference'
        ],
        caveat: 'Digit-order and flip rules vary considerably; organizers must confirm the version.'
    }
];
export function findGameGuide(id) {
    return GAME_GUIDES.find((game)=>game.id === id);
}
function normalizeSearchText(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export function searchGameGuides(query, category) {
    const needle = normalizeSearchText(query);
    if (!needle && query.trim()) return [];
    return GAME_GUIDES.filter((game)=>(!category || game.category === category) && (!needle || [
            game.title,
            game.shortDescription,
            game.summary
        ].some((text)=>normalizeSearchText(text).includes(needle))));
}
