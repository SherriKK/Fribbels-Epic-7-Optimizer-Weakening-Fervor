/*
    Upgrade Advisor (custom build)

    Lists every Heroic/Epic piece below +15 with a verdict:
      Upgrade  - worth rolling to the next checkpoint
      Stop     - stop here, sell or extract
      Skip     - not worth starting at all
    Rules are beginner defaults from community guides; the numbers are editable
    at the top of the tab. Advice only: nothing is ever deleted or sold.

    Click a row: its upgrade panel opens on the right and the existing Enhancing
    analysis below. After each +3 in game, click the substat that went up, enter
    the amount and save; the item is saved the same way the Gear tab's edit
    button saves it.
*/

const STORAGE_KEY = 'upgradeAdvisorSettings';
const DEFAULTS = {
    speedTarget: 12,        // speed wanted at +15 on speed-checked gear
    gameScoreAt12: 72,      // in-game equipment score wanted at +12
    roleAllowance: 8,       // lower score bar for tank / bruiser / res support gear
    speedCheckAllSets: false,
    show: 'active',         // active | upgrade | stop | all
    set: '',                // '' = all sets
    slot: '',               // '' = all gear slots
    showAnalysis: false,    // show the old detailed analysis (charts) below the advisor
    starAllowance: 4        // lower score bar at +9/+12 for pieces that suit a starred hero
};

const WEIGHTS = {
    AttackPercent: 1,
    DefensePercent: 1,
    HealthPercent: 1,
    EffectivenessPercent: 1,
    EffectResistancePercent: 1,
    Attack: 3.46 / 39,
    Health: 3.09 / 174,
    Defense: 4.99 / 31,
    CriticalHitDamagePercent: 8 / 7,
    CriticalHitChancePercent: 8 / 5,
    Speed: 8 / 4
};

// In-game Equipment Score.
// Worked out from 19 in-game examples (levels 85, 88 and 90, Heroic and
// Otherworldly, +0 to +15); every one matches within 1 point:
//   substats: % stats x1, speed x2, crit chance x1.6, crit damage x8/7,
//             flat attack x0.11, flat defense x0.10, flat health x0.02
//   main stat: 5 points at +0, times the enhance multiplier (25 at +15)
const GAME_WEIGHTS = {
    AttackPercent: 1,
    DefensePercent: 1,
    HealthPercent: 1,
    EffectivenessPercent: 1,
    EffectResistancePercent: 1,
    Speed: 2,
    CriticalHitChancePercent: 1.6,
    CriticalHitDamagePercent: 8 / 7,
    Attack: 0.11,
    Defense: 0.10,
    Health: 0.02
};

function mainStatPoints(enhance) {
    return 5 * (MAIN_MULT[Math.max(0, Math.min(15, enhance || 0))] || 1);
}

function substatPoints(item) {
    var total = 0;
    for (var sub of (item.substats || [])) {
        total += (sub.value || 0) * (GAME_WEIGHTS[sub.type] || 0);
    }
    return total;
}

function gameScore(item) {
    return Math.round(substatPoints(item) + mainStatPoints(item.enhance));
}

// Reforging (level 85 at +15 -> level 90) adds to each substat by how many times it
// rolled. Same tables as the app's reforge.js.
const REFORGE_PLAIN = [0, 1, 3, 4, 5, 7, 8];
const REFORGE_CRIT_DMG = [0, 1, 2, 3, 4, 6, 7];
const REFORGE_SPEED = [0, 0, 1, 2, 3, 4, 4];

function canReforge(item) {
    return item.level == 85;
}

// Bonus for a substat that ends with `rolls` rolls (fractional rolls are blended)
function reforgeBonus(type, rolls) {
    const lerp = (table) => {
        const r = Math.max(0, Math.min(6, rolls));
        const lo = Math.floor(r), hi = Math.min(6, lo + 1);
        return table[lo] + (table[hi] - table[lo]) * (r - lo);
    };
    if (PLAIN.includes(type)) return lerp(REFORGE_PLAIN);
    if (type == 'CriticalHitChancePercent') return rolls;
    if (type == 'CriticalHitDamagePercent') return lerp(REFORGE_CRIT_DMG);
    if (type == 'Speed') return lerp(REFORGE_SPEED);
    if (type == 'Attack') return 11 * rolls;
    if (type == 'Defense') return 9 * rolls;
    if (type == 'Health') return 56 * rolls;
    return 0;
}

// Average and maximum value of one upgrade roll, from the app's own roll tables
const ROLLS = {
    85: {
        Plain: {avg: 6, max: 8},
        CriticalHitChancePercent: {avg: 4, max: 5},
        CriticalHitDamagePercent: {avg: 5.5, max: 7},
        Speed: {avg: 3, max: 4},
        Attack: {avg: 39, max: 46},
        Defense: {avg: 31, max: 35},
        Health: {avg: 179, max: 202}
    },
    88: {
        Plain: {avg: 7, max: 9},
        CriticalHitChancePercent: {avg: 4.5, max: 6},
        CriticalHitDamagePercent: {avg: 6, max: 8},
        Speed: {avg: 3.5, max: 4},
        Attack: {avg: 45, max: 53},
        Defense: {avg: 36, max: 40},
        Health: {avg: 203, max: 229}
    }
};

const PLAIN = ['AttackPercent', 'DefensePercent', 'HealthPercent', 'EffectivenessPercent', 'EffectResistancePercent'];
const FLAT = ['Attack', 'Defense', 'Health'];
const ALL_SUBS = ['AttackPercent', 'Attack', 'DefensePercent', 'Defense', 'HealthPercent', 'Health',
    'Speed', 'CriticalHitChancePercent', 'CriticalHitDamagePercent', 'EffectivenessPercent', 'EffectResistancePercent'];

const READABLE = {
    Attack: 'Attack', AttackPercent: 'Attack %', Defense: 'Defense', DefensePercent: 'Defense %',
    Health: 'Health', HealthPercent: 'Health %', Speed: 'Speed',
    CriticalHitChancePercent: 'Crit Chance', CriticalHitDamagePercent: 'Crit Dmg',
    EffectivenessPercent: 'Effectiveness', EffectResistancePercent: 'Effect Resist'
};

// Which stats each type of hero uses: 1 = core stat, 0.5 = useful, missing = unused.
// Used to judge whether a piece's stats make sense together. Deliberately generous:
// a piece only counts as a poor mix when no hero type can use most of its stats.
const ARCHETYPES = [
    {name: 'DPS', stats: {AttackPercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, Speed: 1, Attack: 0.5, HealthPercent: 0.5}},
    {name: 'Atk DPS', stats: {AttackPercent: 1, Speed: 1, EffectivenessPercent: 0.5, EffectResistancePercent: 0.5,
        HealthPercent: 0.5, Attack: 0.5}},   // attack scalers without crit (e.g. Arunka, Aki, Beehoo)
    {name: 'Debuff DPS', stats: {AttackPercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, EffectivenessPercent: 1, Speed: 1, Attack: 0.5}},
    {name: 'Bruiser', stats: {HealthPercent: 1, DefensePercent: 1, CriticalHitChancePercent: 1, CriticalHitDamagePercent: 1, Speed: 1,
        AttackPercent: 0.5, EffectResistancePercent: 0.5, Health: 0.5, Defense: 0.5}},
    {name: 'Counter / res bruiser', stats: {AttackPercent: 1, HealthPercent: 1, EffectResistancePercent: 1, DefensePercent: 0.5,
        CriticalHitChancePercent: 0.5, CriticalHitDamagePercent: 0.5, Speed: 0.5, Health: 0.5}},
    {name: 'Tank', stats: {HealthPercent: 1, DefensePercent: 1, EffectResistancePercent: 1, Speed: 1, Health: 0.5, Defense: 0.5}},
    {name: 'Support', stats: {HealthPercent: 1, DefensePercent: 1, Speed: 1, EffectResistancePercent: 1, EffectivenessPercent: 0.5,
        Health: 0.5, Defense: 0.5}},
    {name: 'Debuffer', stats: {EffectivenessPercent: 1, Speed: 1, HealthPercent: 1, DefensePercent: 0.5, EffectResistancePercent: 0.5,
        AttackPercent: 0.5, Health: 0.5}}
];
const DEFENSIVE_ARCHETYPES = ['Bruiser', 'Counter / res bruiser', 'Tank', 'Support'];

// Which hero types usually wear each set, measured from Fribbels Hero Library builds
// of 122 heroes: each hero was typed by its typical final stats, and a type is listed
// when it makes up at least ~5% of a set's use. Only a tendency: a mismatch adds a
// note, never a Stop.
// Not listed (worn by almost every type, or too few users to judge):
//   Speed, Immunity, Counter (7 types), Rage, Revenge, Injury, Unity, Riposte,
//   Reversal, Warfare, Weakening, Fervor.
const SET_ARCHETYPES = {
    AttackSet: ['DPS', 'Atk DPS', 'Debuff DPS'],
    TorrentSet: ['DPS', 'Atk DPS', 'Debuff DPS'],                                  // DPS 84%
    PenetrationSet: ['DPS', 'Bruiser', 'Atk DPS', 'Debuff DPS'],                   // DPS 62%, Bruiser 17%, Atk DPS 15%
    CriticalSet: ['DPS', 'Bruiser', 'Debuffer', 'Debuff DPS'],                     // DPS 71%, Bruiser 12%
    DestructionSet: ['DPS', 'Bruiser', 'Atk DPS', 'Debuff DPS'],                   // DPS 62%, Bruiser 26%
    LifestealSet: ['DPS', 'Counter / res bruiser', 'Bruiser', 'Atk DPS'],
    HitSet: ['Debuffer', 'Atk DPS', 'Debuff DPS', 'DPS'],                          // Debuffer 67%
    ResistSet: ['Support', 'Debuffer', 'Tank', 'Counter / res bruiser'],           // Support 37%, Debuffer 31%, Tank 18%
    HealthSet: ['Tank', 'Support', 'Bruiser', 'Debuffer'],                         // Tank 47%
    DefenseSet: ['Tank', 'Debuffer', 'Support', 'Counter / res bruiser'],          // Tank 73%
    ProtectionSet: ['Tank', 'Support', 'Debuffer', 'Bruiser'],                     // Tank 46%
    PursuitSet: ['Debuffer', 'Tank', 'Support', 'Counter / res bruiser', 'DPS']    // Debuffer 39%, Tank 26%
};


// Fit of a piece to its best hero type, 0..1. On necklace, ring and boots the
// main stat is chosen too and counts double; weapon/helmet/armor mains are always
// flat and are ignored.
function statFit(item, allowed) {
    const parts = (item.substats || []).map(x => ({type: x.type, weight: 1}));
    if (['Necklace', 'Ring', 'Boots'].includes(item.gear) && item.main && item.main.type) {
        parts.push({type: item.main.type, weight: 2});
    }
    const total = parts.reduce((a, p) => a + p.weight, 0) || 1;
    var best = {name: '', fit: 0, useful: 0, count: parts.length};
    for (var a of ARCHETYPES) {
        if (allowed && !allowed.includes(a.name)) continue;
        const got = parts.reduce((sum, p) => sum + (a.stats[p.type] || 0) * p.weight, 0);
        const fit = got / total;
        if (fit > best.fit) {
            best = {name: a.name, fit: fit, useful: parts.filter(p => a.stats[p.type] == 1).length, count: parts.length};
        }
    }
    return best;
}

// Main stat multiplier by enhance level (+0 .. +15)
// Level 88+ pieces roll higher (5-9% instead of 4-8%, crit dmg up to 8, crit chance up to 6), so at +12
// they score about 8 points more than level 85 pieces of the same quality (simulated with the app's own
// roll odds: top 10% 70 vs 77, top 5% 71 vs 79, top 1% 74 vs 82). The +12 bar is set for level 85.
const LEVEL88_EXTRA = 8;

const MAIN_MULT = [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.3, 3.6, 3.9, 4.25, 5];

const VERDICT_ORDER = {Upgrade: 0, Stop: 1, Skip: 2};

var settings = loadSettings();
var grid = null;
var rows = [];
var lastBackup = null;

function loadSettings() {
    try {
        return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
    } catch (e) {
        return Object.assign({}, DEFAULTS);
    }
}

function saveSettings() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {}
}

function rollTable(item) {
    return item.level >= 88 ? ROLLS[88] : ROLLS[85];
}

function rollInfo(item, type) {
    const table = rollTable(item);
    return PLAIN.includes(type) ? table.Plain : table[type];
}

/*
    Returns null for finished (+15) gear, otherwise a row for the grid.
*/
// Starred heroes this piece suits (see starHeroes.js). Never throws.
function starNames(item, stars) {
    if (!stars || !stars.length) return [];
    try {
        const mod = starModule();
        if (!mod || !mod.suits) return [];
        return stars.filter(p => mod.suits(item, p)).map(p => p.label || p.name);
    } catch (e) {
        return [];
    }
}

function starModule() {
    try {
        return require('./starHeroes.js');
    } catch (e) {
        return null;
    }
}

function analyze(item, s, stars) {
    if (!item || item.enhance >= 15) return null;

    const subs = item.substats || [];
    const types = subs.map(x => x.type);
    const has = t => types.includes(t);
    const stage = Math.floor(item.enhance / 3);          // checkpoints already passed
    const nextCheckpoint = Math.min(15, (stage + 1) * 3);
    const rollsLeft = 5 - stage;
    const heroicNewSubPending = item.rank == 'Heroic' && subs.length < 4 && item.enhance < 12;
    const existingRollsLeft = Math.max(0, rollsLeft - (heroicNewSubPending ? 1 : 0));
    const score = Math.round(item.reforgedWss || item.wss || 0);
    const anyFit = statFit(item);
    const setTypes = SET_ARCHETYPES[item.set];
    const setFit = setTypes ? statFit(item, setTypes) : anyFit;
    // Use the set's hero types when the stats suit one of them; otherwise fall
    // back to whichever type the stats suit, and say the set does not match.
    const setMismatch = setTypes && setFit.fit < 0.6 && anyFit.fit >= 0.6;
    const fit = setMismatch ? anyFit : (setFit.fit >= 0.6 ? setFit : anyFit);

    const row = {
        id: item.id,
        item: item,
        set: item.set,
        gear: item.gear,
        rank: item.rank,
        level: item.level,
        enhance: item.enhance,
        main: READABLE[item.main && item.main.type] || (item.main && item.main.type) || '',
        role: fit.name,
        score: score,
        game: gameScore(item),
        gameExp: '',
        equipped: item.equippedByName || '',
        star: '',
        verdict: 'Upgrade',
        reason: '',
        speedNow: '',
        speedExp: '',
        speedBest: '',
        scoreExp: '',
        priority: 0
    };

    const finish = (verdict, reason) => {
        row.verdict = verdict;
        row.reason = reason;
        return row;
    };
    const suitsStars = starNames(item, stars);
    row.star = suitsStars.length ? '\u2605 ' + suitsStars.join(', ') : '';

    // Not worth starting
    if (item.level == 0) return finish('Skip', 'Scan problem: fix this item on the Gear tab (Level = 0 filter) first');
    if (item.rank != 'Epic' && item.rank != 'Heroic') return finish('Skip', 'Below Heroic (purple): not worth enhancing');
    if (item.level < 85) return finish('Skip', 'Below level 85: not worth enhancing');

    // Estimates
    const tableSpeed = rollTable(item).Speed;
    const spd = subs.find(x => x.type == 'Speed');
    const nSubs = Math.max(subs.length, 1);
    const reforge = canReforge(item);
    if (spd) {
        const rollsNow = spd.rolls || 1;
        const expRolls = rollsNow + existingRollsLeft / nSubs;
        const bestRolls = rollsNow + existingRollsLeft;
        row.speedNow = spd.value;
        row.speedExp = Math.round(spd.value + existingRollsLeft * tableSpeed.avg / nSubs +
            (reforge ? reforgeBonus('Speed', expRolls) : 0));
        row.speedBest = Math.round(spd.value + existingRollsLeft * tableSpeed.max +
            (reforge ? reforgeBonus('Speed', bestRolls) : 0));
    } else if (heroicNewSubPending) {
        row.speedNow = 0;
        row.speedBest = tableSpeed.max * (rollsLeft >= 2 ? 2 : 1);
    }

    var avgGain = 0;
    var avgGameGain = 0;
    for (var sub of subs) {
        const info = rollInfo(item, sub.type);
        if (info) {
            avgGain += info.avg * (WEIGHTS[sub.type] || 0);
            avgGameGain += info.avg * (GAME_WEIGHTS[sub.type] || 0);
        }
    }
    avgGain = avgGain / nSubs;
    avgGameGain = avgGameGain / nSubs;
    row.scoreExp = Math.round(score + existingRollsLeft * avgGain + (heroicNewSubPending ? 6 : 0));
    var reforgePoints = 0;
    if (reforge) {
        for (var sub of subs) {
            const expRolls = (sub.rolls || 1) + existingRollsLeft / nSubs;
            reforgePoints += reforgeBonus(sub.type, expRolls) * (GAME_WEIGHTS[sub.type] || 0);
        }
    }
    row.gameExp = Math.round(substatPoints(item) + existingRollsLeft * avgGameGain +
        (heroicNewSubPending ? 6 : 0) + mainStatPoints(15) + reforgePoints);
    row.priority = row.gameExp;

    // Stats that no hero type can mostly use
    if (fit.fit < 0.6) {
        return finish(item.enhance < 3 ? 'Skip' : 'Stop',
            'Poor stat mix: even the best fit (' + fit.name + ') has only ' + fit.useful + ' of its ' + fit.count + ' stats as core stats');
    }
    var niche = '';
    if (setMismatch) {
        niche = 'Set mismatch: stats suit ' + fit.name + ', but ' + String(item.set).replace(/Set$/, '') +
            ' set is usually worn by ' + setTypes.join(' / ') + '. ';
    } else if (fit.fit < 0.8) {
        niche = 'Niche mix (best fit ' + fit.name + '). ';
    }

    // Upgrades wasted on flat stats
    const wasted = subs.filter(x => FLAT.includes(x.type))
        .reduce((total, x) => total + Math.max(0, (x.rolls || 1) - 1), 0);
    if (wasted >= 2) {
        return finish('Stop', wasted + ' upgrades already landed on flat stats');
    }

    // Speed checks
    const speedTracked = spd && (item.set == 'SpeedSet' || s.speedCheckAllSets);
    if (speedTracked) {
        const speedGained = (spd.rolls || 1) - 1;
        const checkStage = item.rank == 'Heroic' ? 1 : 2;   // purple at +3, red at +6
        if (stage >= checkStage && speedGained == 0) {
            return finish('Stop', 'Speed check failed: speed did not roll by +' + (checkStage * 3));
        }
        if (row.speedBest < s.speedTarget) {
            return finish('Stop', 'Even perfect rolls only reach ' + row.speedBest + ' speed (target ' + s.speedTarget + ')');
        }
    }

    // Game score pace at +9 and +12
    const game = row.game;
    const starAllowance = suitsStars.length ? (Number(s.starAllowance) || 0) : 0;
    const roleAllowance = DEFENSIVE_ARCHETYPES.includes(fit.name) ? (Number(s.roleAllowance) || 0) : 0;
    const levelExtra = item.level >= 88 ? LEVEL88_EXTRA : 0;
    const bar12 = s.gameScoreAt12 + levelExtra - roleAllowance - starAllowance;
    const barParts = [];
    if (levelExtra) barParts.push('level 88 +' + levelExtra);
    if (roleAllowance) barParts.push('tank/bruiser -' + roleAllowance);
    if (starAllowance) barParts.push('star -' + starAllowance);
    const starNote = barParts.length ? ' (' + barParts.join(', ') + ')' : '';
    if (stage >= 4 && game < bar12) {
        return finish('Stop', 'Score ' + game + ' at +12 is under the bar of ' + bar12 + starNote);
    }
    if (stage == 3 && game < bar12 - 12) {
        return finish('Stop', 'Score ' + game + ' at +9 is far behind pace (want about ' + (bar12 - 8) + ')' + starNote);
    }

    // Worth continuing
    var reason;
    if (speedTracked) {
        reason = 'Speed ' + spd.value + ' now, about ' + row.speedExp + ' expected at +15 (best ' + row.speedBest + ')';
    } else if (stage >= 3) {
        reason = 'Score on pace (' + game + ', bar ' + (stage >= 4 ? bar12 : bar12 - 8) + ')' + starNote;
    } else if (spd) {
        reason = 'Has speed; roll and check again';
    } else {
        reason = 'Useful stat mix; roll and check again';
    }
    return finish('Upgrade', 'To +' + nextCheckpoint + ': ' + niche + reason);
}

/* ---------------- UI ---------------- */

function exists(name) {
    return typeof global !== 'undefined' && typeof global[name] !== 'undefined';
}

function notify(kind, text) {
    try {
        if (typeof Notifier !== 'undefined') {
            Notifier[kind](text);
            return;
        }
    } catch (e) {}
    console.warn('Upgrade advisor:', text);
}

function setIcon(name) {
    try {
        return '<img class="optimizerSetIcon" src=' + Assets.getSetAsset(name) + '></img>';
    } catch (e) {
        return name;
    }
}

function gearIcon(name) {
    try {
        return '<img class="optimizerSetIcon" src=' + Assets.getGearAsset(name) + '></img>';
    } catch (e) {
        return name;
    }
}

function verdictStyle(params) {
    const colors = {
        Upgrade: {backgroundColor: '#2f6b35', color: '#ffffff'},
        Stop: {backgroundColor: '#7a2727', color: '#ffffff'},
        Skip: {backgroundColor: '#555555', color: '#ffffff'}
    };
    return colors[params.value] || null;
}

function visibleRows() {
    var filtered = rows;
    if (settings.set) filtered = filtered.filter(r => r.set == settings.set);
    if (settings.slot) filtered = filtered.filter(r => r.gear == settings.slot);
    if (settings.show == 'active') filtered = filtered.filter(r => r.verdict != 'Skip');
    if (settings.show == 'upgrade') filtered = filtered.filter(r => r.verdict == 'Upgrade');
    if (settings.show == 'stop') filtered = filtered.filter(r => r.verdict == 'Stop');
    return filtered.slice().sort((a, b) =>
        (VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict]) || (b.priority - a.priority));
}

function initGrid() {
    ensurePanel();
    const div = document.getElementById('advisor-grid');
    if (!div || grid) return;

    const options = {
        defaultColDef: {width: 55, sortable: true, resizable: true},
        columnDefs: [
            {headerName: 'Verdict', field: 'verdict', width: 75, cellStyle: verdictStyle},
            {headerName: 'Why', field: 'reason', width: 380, tooltipField: 'reason'},
            {headerName: 'Set', field: 'set', width: 45, cellRenderer: p => setIcon(p.value)},
            {headerName: 'Gear', field: 'gear', width: 45, cellRenderer: p => gearIcon(p.value)},
            {headerName: 'Rank', field: 'rank', width: 60},
            {headerName: 'Lvl', field: 'level', width: 45},
            {headerName: '+', field: 'enhance', width: 40},
            {headerName: 'Main', field: 'main', width: 95},
            {headerName: 'Spd', field: 'speedNow', width: 45},
            {headerName: 'Spd@15', field: 'speedExp', width: 60, headerTooltip: 'Expected speed at +15 (after reforge for level 85 gear)'},
            {headerName: 'Best', field: 'speedBest', width: 50, headerTooltip: 'Best possible speed at +15 (after reforge for level 85 gear)'},
            {headerName: 'Score', field: 'game', width: 55, headerTooltip: 'In-game Equipment Score'},
            {headerName: 'Score@15', field: 'gameExp', width: 70, headerTooltip: 'Expected in-game Equipment Score at +15 (after reforge for level 85 gear)'},
            {headerName: 'Role', field: 'role', width: 85},
            {headerName: 'Star', field: 'star', width: 130, tooltipField: 'star', headerTooltip: 'Starred heroes this piece suits'},
            {headerName: 'Equipped', field: 'equipped', width: 110}
        ],
        rowData: [],
        rowSelection: 'single',
        suppressCellSelection: true,
        onRowClicked: event => {
            selectedId = event.data.id;
            chosenType = null;
            renderPanel();
            showAnalysis(event.data.item);
        }
    };
    grid = new Grid(div, options);
}

async function refresh() {
    if (!exists('Api')) return;
    initGrid();
    if (!grid) return;

    const response = await Api.getAllItems();
    const items = (response && response.items) || [];
    var stars = [];
    try {
        const mod = starModule();
        stars = mod && mod.starProfiles ? mod.starProfiles() : [];
    } catch (e) {
        stars = [];
    }
    rows = items.map(item => analyze(item, settings, stars)).filter(x => x);
    ensureFilters();
    fillFilters();
    grid.gridOptions.api.setRowData(visibleRows());

    const count = verdict => rows.filter(r => r.verdict == verdict).length;
    const label = document.getElementById('advCount');
    if (label) {
        label.innerHTML = count('Upgrade') + ' upgrade, ' + count('Stop') + ' stop, ' + count('Skip') + ' skip' +
            ((settings.set || settings.slot) ? ' (showing ' + visibleRows().length + ')' : '');
    }
    renderPanel();
}

function enhancingTab() {
    if (exists('EnhancingTab')) return global.EnhancingTab;
    try {
        return require('./enhancingTab.js');
    } catch (e) {
        return null;
    }
}

// The old enhancing-tab analysis (preview, bars, charts) below the advisor
const ANALYSIS_CLASSES = ['enhanceGuide', 'enhanceContainer', 'enhanceSecondRow', 'enhanceThirdRow'];
var lastAnalyzed = null;

function setAnalysisVisible(visible) {
    const section = document.getElementById('enhancingSection') || document;
    for (var cls of ANALYSIS_CLASSES) {
        for (var el of section.getElementsByClassName(cls)) el.style.display = visible ? '' : 'none';
    }
}

// Draws the analysis only when "Show detailed analysis" is on, and never scrolls the page
async function showAnalysis(item) {
    lastAnalyzed = item;
    if (!settings.showAnalysis) {
        setAnalysisVisible(false);
        return;
    }
    const tab = enhancingTab();
    if (!tab || !tab.redrawEnhanceGuide) return;
    try {
        setAnalysisVisible(true);
        await tab.redrawEnhanceGuide(JSON.parse(JSON.stringify(item)));
    } catch (e) {
        console.error('Upgrade advisor: could not draw analysis', e);
    }
}

var selectedId = null;
var chosenType = null;
var lastSaved = null;

function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Puts an upgrade panel to the right of the list (built here, so app.html needs no change)
function ensurePanel() {
    if (document.getElementById('advPanel')) return;
    const gridDiv = document.getElementById('advisor-grid');
    if (!gridDiv) return;

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex; gap:12px; align-items:flex-start;';
    gridDiv.parentNode.insertBefore(wrap, gridDiv);
    wrap.appendChild(gridDiv);
    gridDiv.style.flex = '1';
    gridDiv.style.width = 'auto';
    gridDiv.style.minWidth = '0';

    const panel = document.createElement('div');
    panel.id = 'advPanel';
    panel.style.cssText = 'width:360px; min-height:320px; padding:10px; border:1px solid #666; border-radius:6px; color: var(--font-color); box-sizing:border-box;';
    wrap.appendChild(panel);

    // Old popup controls are no longer used
    const oldButton = document.getElementById('advRecord');
    if (oldButton) oldButton.style.display = 'none';
    const advisor = document.getElementById('upgradeAdvisor');
    if (advisor) {
        for (var child of advisor.children) {
            if (child.textContent && child.textContent.trim().startsWith('Click a row')) {
                child.textContent = 'Click a piece in the list. Its upgrade panel opens on the right and its analysis below. After each +3 in game, record which substat went up.';
            }
        }
    }
}

function nextCheckpoint(item) {
    return Math.min(15, (Math.floor(item.enhance / 3) + 1) * 3);
}

function buttonStyle(active) {
    return 'margin:2px; padding:4px 8px; border-radius:4px; cursor:pointer; border:1px solid #888; ' +
        (active ? 'background:#2f6b35; color:#fff;' : 'background:transparent; color: var(--font-color);');
}

function renderPanel() {
    const panel = document.getElementById('advPanel');
    if (!panel) return;

    const row = rows.find(r => r.id == selectedId);
    if (!row) {
        if (lastSaved && lastSaved.id == selectedId && lastSaved.enhance >= 15) {
            panel.innerHTML = '<p><b>Finished: this piece is now +15.</b></p>' +
                '<p>It has left the list. Find it on the Gear tab.</p>' +
                '<button id="advUndoPanel" style="' + buttonStyle(false) + '">Undo last record</button>';
            document.getElementById('advUndoPanel').onclick = () => undoLast();
        } else {
            panel.innerHTML = '<p>Click a piece in the list to record its upgrades here.</p>';
        }
        return;
    }

    const item = row.item;
    const next = nextCheckpoint(item);
    const subs = item.substats || [];
    const needsNew = item.rank == 'Heroic' && subs.length < 4 && next == 12;
    const verdictColor = {Upgrade: '#2f6b35', Stop: '#7a2727', Skip: '#555555'}[row.verdict];

    var h = '';
    h += '<div><b>' + esc(item.rank + ' ' + item.gear) + '</b> &middot; ' + esc(item.set) +
         ' &middot; Lv ' + item.level + ' &middot; <b>+' + item.enhance + '</b></div>';
    h += '<div style="margin:6px 0; padding:5px 7px; border-radius:4px; color:#fff; background:' + verdictColor + '">' +
         esc(row.verdict + ': ' + row.reason) + '</div>';

    // Checkpoint buttons
    h += '<div style="margin:8px 0">';
    for (var c of [3, 6, 9, 12, 15]) {
        const done = c <= item.enhance;
        const isNext = c == next;
        h += '<button disabled style="' + buttonStyle(isNext) + (done ? 'opacity:0.6;' : '') + (!done && !isNext ? 'opacity:0.35;' : '') + '">+' +
             c + (done ? ' &#10003;' : '') + '</button>';
    }
    h += '</div>';

    h += '<div style="margin:6px 0">Enhanced to <b>+' + next + '</b> in game? ';
    if (needsNew) {
        const subTypes = subs.map(x => x.type);
        const newTypes = ALL_SUBS.filter(t => !subTypes.includes(t) && t != item.main.type);
        h += 'It gained a new substat:</div>';
        h += '<select id="advNewType">' + newTypes.map(t => '<option value="' + t + '">' + READABLE[t] + '</option>').join('') + '</select>';
    } else {
        h += 'Click the substat that went up:</div>';
        for (var sub of subs) {
            const info = rollInfo(item, sub.type);
            const range = info ? ' title="Usual roll: up to ' + info.max + '"' : '';
            h += '<button class="advSub" data-type="' + sub.type + '"' + range + ' style="' + buttonStyle(chosenType == sub.type) + '">' +
                 esc(READABLE[sub.type] || sub.type) + ' ' + sub.value + '</button>';
        }
    }

    h += '<div style="margin-top:8px">It went up by <input id="advValue" type="number" min="1" style="width:70px"></div>';
    h += '<div style="margin-top:6px; opacity:0.7; font-size:90%">Main stat stays at ' + item.main.value +
         ' (the app always shows main stats at their +15 value).</div>';
    h += '<div style="margin-top:10px">' +
         '<button id="advSave" style="' + buttonStyle(true) + '">Save +' + next + '</button>' +
         '<button id="advUndoPanel" style="' + buttonStyle(false) + '">Undo last record</button></div>';

    panel.innerHTML = h;

    for (var b of panel.querySelectorAll('.advSub')) {
        b.onclick = (e) => {
            chosenType = e.currentTarget.dataset.type;
            for (var other of panel.querySelectorAll('.advSub')) {
                other.style.cssText = buttonStyle(other.dataset.type == chosenType);
            }
        };
    }
    document.getElementById('advSave').onclick = () => saveStep(item, next, needsNew);
    document.getElementById('advUndoPanel').onclick = () => undoLast();
}

async function saveStep(item, next, needsNew) {
    var type = chosenType;
    if (needsNew) {
        type = document.getElementById('advNewType').value;
    } else if (!type) {
        notify('warn', 'Click the substat that went up first.');
        return;
    }
    const value = parseFloat(document.getElementById('advValue').value);
    if (!(value > 0)) {
        notify('warn', 'Enter how much the substat went up.');
        return;
    }
    const main = item.main.value;   // already the +15 value; enhancing does not change it in the app
    chosenType = null;
    await saveUpgrade(item, {newEnhance: next, main: main, rolls: [{isNew: needsNew, type: type, value: value}]});
}

function applyUpgrade(item, upgrade) {
    const edited = JSON.parse(JSON.stringify(item));
    var newType = null;
    for (var roll of upgrade.rolls) {
        if (roll.isNew) {
            newType = roll.type;
            edited.substats.push({type: roll.type, value: roll.value, rolls: 1});
            continue;
        }
        const type = roll.type == '__new__' ? newType : roll.type;
        const sub = edited.substats.find(x => x.type == type);
        if (!sub) continue;
        sub.value = Math.round((sub.value + roll.value) * 100) / 100;
        sub.rolls = (sub.rolls || 1) + 1;
    }
    edited.enhance = upgrade.newEnhance;
    edited.main.value = upgrade.main;
    delete edited.alreadyPredictedReforge;
    return edited;
}

async function saveUpgrade(item, upgrade) {
    try {
        const edited = applyUpgrade(item, upgrade);
        ItemAugmenter.augment([edited]);
        await Api.editItems([edited]);
        lastBackup = JSON.parse(JSON.stringify(item));
        lastSaved = edited;
        await afterEdit(edited);
        notify('success', 'Recorded upgrade to +' + upgrade.newEnhance);
        await refresh();
        selectRow(edited.id);
        const fresh = rows.find(r => r.id == edited.id);
        if (fresh) showAnalysis(fresh.item);
    } catch (e) {
        console.error('Upgrade advisor: save failed', e);
        notify('error', 'Could not save the upgrade: ' + e);
    }
}

async function undoLast() {
    if (!lastBackup) {
        notify('warn', 'Nothing to undo.');
        return;
    }
    try {
        await Api.editItems([lastBackup]);
        await afterEdit(lastBackup);
        notify('success', 'Undid the last recorded upgrade');
        selectedId = lastBackup.id;
        lastBackup = null;
        lastSaved = null;
        await refresh();
        selectRow(selectedId);
    } catch (e) {
        notify('error', 'Undo failed: ' + e);
    }
}

async function afterEdit(item) {
    try {
        if (exists('ItemsTab')) global.ItemsTab.redraw(item);
    } catch (e) {}

    // Guard: never autosave while the backend holds no heroes, or the save file
    // would lose the hero list (this happened once when hero loading failed).
    try {
        const response = await Api.getAllHeroes();
        const heroes = (response && response.heroes) || [];
        if (heroes.length == 0) {
            notify('error', 'Not saved to file: the app has no heroes loaded right now. Restart the app before recording more upgrades.');
            return;
        }
    } catch (e) {
        notify('error', 'Not saved to file: could not check the hero list. Restart the app before recording more upgrades.');
        return;
    }
    try {
        if (exists('Saves')) global.Saves.autoSave();
    } catch (e) {}
}

function selectRow(id) {
    if (!grid) return;
    grid.gridOptions.api.forEachNode(node => {
        if (node.data.id == id) {
            node.setSelected(true, true);
            grid.gridOptions.api.ensureNodeVisible(node);
        }
    });
}

function bindNumber(id, key) {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = settings[key];
    el.addEventListener('change', () => {
        const v = parseFloat(el.value);
        if (!isNaN(v)) {
            settings[key] = v;
            saveSettings();
            refresh();
        }
    });
}

function readableSet(name) {
    return String(name || '').replace(/Set$/, '');
}

function ensureFilters() {
    const show = document.getElementById('advShow');
    if (!show || document.getElementById('advSet')) return;

    const setSelect = document.createElement('select');
    setSelect.id = 'advSet';
    const slotSelect = document.createElement('select');
    slotSelect.id = 'advSlot';
    show.parentNode.insertBefore(slotSelect, show.nextSibling);
    show.parentNode.insertBefore(setSelect, show.nextSibling);

    setSelect.addEventListener('change', () => {
        settings.set = setSelect.value;
        saveSettings();
        if (grid) grid.gridOptions.api.setRowData(visibleRows());
    });
    slotSelect.addEventListener('change', () => {
        settings.slot = slotSelect.value;
        saveSettings();
        if (grid) grid.gridOptions.api.setRowData(visibleRows());
    });
}

// "Star allowance" box next to the tank/bruiser allowance (built here, so app.html needs no change)
function addStarAllowanceInput() {
    try {
        const role = document.getElementById('advRoleAllowance');
        if (!role || document.getElementById('advStarAllowance')) return;
        const span = document.createElement('span');
        span.innerHTML = 'Star allowance <input id="advStarAllowance" type="number" min="0" style="width:50px" ' +
            'title="Lower score bar at +9/+12 for pieces that suit a starred hero">';
        const holder = role.parentNode;
        if (holder && holder.tagName == 'SPAN' && holder.parentNode) holder.parentNode.insertBefore(span, holder.nextSibling);
        else role.parentNode.insertBefore(span, role.nextSibling);
        bindNumber('advStarAllowance', 'starAllowance');
        document.addEventListener('starHeroesChanged', () => refresh());
    } catch (e) {
        console.error('Upgrade advisor: star allowance box failed', e);
    }
}

// Checkbox to show or hide the detailed analysis; hidden by default so clicking a row keeps you in place
function setupAnalysisToggle() {
    try {
        const show = document.getElementById('advShow');
        if (show && !document.getElementById('advShowAnalysis')) {
            const label = document.createElement('label');
            label.innerHTML = '<input id="advShowAnalysis" type="checkbox"> Show detailed analysis below';
            show.parentNode.appendChild(label);
            const box = document.getElementById('advShowAnalysis');
            box.checked = !!settings.showAnalysis;
            box.addEventListener('change', () => {
                settings.showAnalysis = box.checked;
                saveSettings();
                if (box.checked && lastAnalyzed) showAnalysis(lastAnalyzed);
                else setAnalysisVisible(box.checked);
            });
        }
        setAnalysisVisible(!!settings.showAnalysis);

        // The magnifying glass on other tabs still opens the analysis here, even when it is hidden
        const tab = enhancingTab();
        if (tab && tab.redrawEnhanceGuideFromRemoteId && !tab.__advisorWrapped) {
            const original = tab.redrawEnhanceGuideFromRemoteId;
            tab.redrawEnhanceGuideFromRemoteId = function () {
                setAnalysisVisible(true);
                return original.apply(this, arguments);
            };
            tab.__advisorWrapped = true;
        }
    } catch (e) {
        console.error('Upgrade advisor: analysis toggle failed', e);
    }
}

// Fill the set list with the sets you actually own (below +15)
function fillFilters() {
    const setSelect = document.getElementById('advSet');
    const slotSelect = document.getElementById('advSlot');
    if (!setSelect || !slotSelect) return;

    const sets = Array.from(new Set(rows.map(r => r.set).filter(x => x))).sort();
    if (settings.set && !sets.includes(settings.set)) sets.push(settings.set);
    setSelect.innerHTML = '<option value="">All sets</option>' +
        sets.map(s => '<option value="' + s + '">' + esc(readableSet(s)) + '</option>').join('');
    setSelect.value = settings.set || '';

    const slots = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
    slotSelect.innerHTML = '<option value="">All slots</option>' +
        slots.map(s => '<option value="' + s + '">' + s + '</option>').join('');
    slotSelect.value = settings.slot || '';
}

function setup() {
    if (!document.getElementById('upgradeAdvisor')) return;

    bindNumber('advSpeedTarget', 'speedTarget');
    bindNumber('advScoreAt12', 'gameScoreAt12');
    const scoreInput = document.getElementById('advScoreAt12');
    if (scoreInput && scoreInput.parentNode && scoreInput.parentNode.firstChild &&
        scoreInput.parentNode.firstChild.nodeType == 3) {
        scoreInput.parentNode.firstChild.textContent = 'Score at +12 (lv85) ';
    }
    if (scoreInput) scoreInput.title = 'In-game score a level 85 piece needs at +12. Level 88+ pieces automatically need ' +
        LEVEL88_EXTRA + ' more, because they roll higher.';
    bindNumber('advRoleAllowance', 'roleAllowance');
    addStarAllowanceInput();

    const allSets = document.getElementById('advSpeedAllSets');
    allSets.checked = !!settings.speedCheckAllSets;
    allSets.addEventListener('change', () => {
        settings.speedCheckAllSets = allSets.checked;
        saveSettings();
        refresh();
    });

    const show = document.getElementById('advShow');
    show.value = settings.show;
    show.addEventListener('change', () => {
        settings.show = show.value;
        saveSettings();
        if (grid) grid.gridOptions.api.setRowData(visibleRows());
    });

    ensureFilters();
    setupAnalysisToggle();

    document.getElementById('advRefresh').addEventListener('click', () => refresh());
    document.getElementById('advUndo').addEventListener('click', () => undoLast());

    const onShow = () => setTimeout(() => refresh(), 50);
    const label = document.getElementById('tab5label');
    if (label) label.addEventListener('click', onShow);
    const radio = document.getElementById('tab5');
    if (radio) radio.addEventListener('change', onShow);

    // Star heroes report (separate file; if it fails, the advisor above keeps working)
    try {
        require('./starHeroes.js').setup();
    } catch (e) {
        console.error('Upgrade advisor: star heroes could not start', e);
    }
}

if (typeof document !== 'undefined') {
    if (document.readyState == 'loading') {
        document.addEventListener('DOMContentLoaded', setup);
    } else {
        setup();
    }
}

module.exports = {
    analyze: analyze,
    applyUpgrade: applyUpgrade,
    refresh: refresh,
    DEFAULTS: DEFAULTS
};
