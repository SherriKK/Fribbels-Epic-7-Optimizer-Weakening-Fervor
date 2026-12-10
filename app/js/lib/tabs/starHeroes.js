// Star Heroes: a read-only gap report for the heroes you star.
// Compares each starred hero's current stats against hero-library builds
// (median / top 10% / top 1%) for the set combination the hero is wearing.
// Nothing here edits gear or heroes, and nothing here writes the save file.
// Library numbers are a general tendency, not a rule.

const LIB_KEY = 'starHeroesLibrary';
const LIB_PATH_KEY = 'starHeroesLibraryPath';
const STARS_KEY = 'starHeroesList';
const TIER_KEY = 'starHeroesTier';
const FILL_PCT_KEY = 'starHeroesFillPct';
const SUIT_MIN_WEIGHT = 0.1;   // a stat this hero's players put at least 10% of their investment into
const SUIT_MIN_SET_PCT = 10;   // a set at least 10% of this hero's builds wear

const STATS = ['atk', 'hp', 'def', 'spd', 'cr', 'cd', 'eff', 'res'];
const STAT_NAMES = {atk: 'Attack', hp: 'Health', def: 'Defense', spd: 'Speed', cr: 'Crit Chance',
    cd: 'Crit Dmg', eff: 'Effectiveness', res: 'Effect Resist'};
const PCT_STATS = ['cr', 'cd', 'eff', 'res'];

// Same piece rule the collector used, so set combinations match exactly
const FOUR_PIECE = ['set_att', 'set_counter', 'set_cri_dmg', 'set_rage', 'set_revenge', 'set_scar', 'set_speed',
    'set_vampire', 'set_shield', 'set_revenant', 'set_riposte', 'set_weak'];

// Hero library set code -> app set name (copied from the app's scanner)
const APP_SET = {
    set_acc: 'HitSet', set_att: 'AttackSet', set_coop: 'UnitySet', set_counter: 'CounterSet',
    set_cri_dmg: 'DestructionSet', set_cri: 'CriticalSet', set_def: 'DefenseSet', set_immune: 'ImmunitySet',
    set_max_hp: 'HealthSet', set_penetrate: 'PenetrationSet', set_rage: 'RageSet', set_res: 'ResistSet',
    set_revenge: 'RevengeSet', set_scar: 'InjurySet', set_speed: 'SpeedSet', set_vampire: 'LifestealSet',
    set_shield: 'ProtectionSet', set_torrent: 'TorrentSet', set_revenant: 'ReversalSet', set_riposte: 'RiposteSet',
    set_chase: 'PursuitSet', set_opener: 'WarfareSet', set_weak: 'WeakeningSet', set_might: 'FervorSet'
};
const CODE_OF = {};
for (var code in APP_SET) CODE_OF[APP_SET[code]] = code;

// Pieces needed for the bonus in game (from the app's constants)
const APP_PIECES = {
    HealthSet: 2, DefenseSet: 2, AttackSet: 4, SpeedSet: 4, CriticalSet: 2, HitSet: 2, DestructionSet: 4,
    LifestealSet: 4, CounterSet: 4, ResistSet: 2, UnitySet: 2, RageSet: 4, ImmunitySet: 2, PenetrationSet: 2,
    RevengeSet: 4, InjurySet: 4, ProtectionSet: 4, TorrentSet: 2, ReversalSet: 4, RiposteSet: 4,
    WarfareSet: 4, PursuitSet: 2, WeakeningSet: 4, FervorSet: 2
};
const SET_LABEL = {
    HitSet: 'Hit', AttackSet: 'Attack', UnitySet: 'Unity', CounterSet: 'Counter', DestructionSet: 'Destruction',
    CriticalSet: 'Critical', DefenseSet: 'Defense', ImmunitySet: 'Immunity', HealthSet: 'Health',
    PenetrationSet: 'Penetration', RageSet: 'Rage', ResistSet: 'Resist', RevengeSet: 'Revenge', InjurySet: 'Injury',
    SpeedSet: 'Speed', LifestealSet: 'Lifesteal', ProtectionSet: 'Protection', TorrentSet: 'Torrent',
    ReversalSet: 'Reversal', RiposteSet: 'Riposte', PursuitSet: 'Pursuit', WarfareSet: 'Warfare',
    WeakeningSet: 'Weakening', FervorSet: 'Fervor'
};

const SLOTS = ['Weapon', 'Helmet', 'Armor', 'Necklace', 'Ring', 'Boots'];
const CORE_SET_PCT = 60;     // a set this many % of builds wear counts as "core" for the hero
const RARE_SET_PCT = 10;     // a set fewer % of builds wear gets a note
const MIN_TOP1 = 20;         // fewer builds than this in the top 1% -> use top 10% instead

// ---------- pure helpers (tested outside the app) ----------

function setCode(name) {
    return CODE_OF[name] || null;
}

// The hero's set combination, written the same way as the collector ("set_max_hp + set_opener x2")
function setKey(equipment) {
    const pieces = {};
    for (var slot of SLOTS) {
        const item = equipment && equipment[slot];
        const c = item && setCode(item.set);
        if (c) pieces[c] = (pieces[c] || 0) + 1;
    }
    const active = [];
    for (var c2 in pieces) {
        const need = FOUR_PIECE.includes(c2) ? 4 : 2;
        const times = Math.floor(pieces[c2] / need);
        if (times > 0) active.push(times > 1 ? c2 + ' x' + times : c2);
    }
    return active.sort().join(' + ') || '(broken sets)';
}

// Pieces of each set the hero wears, by library code
function wornPieces(equipment) {
    const pieces = {};
    for (var slot of SLOTS) {
        const item = equipment && equipment[slot];
        const c = item && setCode(item.set);
        if (c) pieces[c] = (pieces[c] || 0) + 1;
    }
    return pieces;
}

// Readable label for a set combination key, using the game's piece counts
function setsLabel(key) {
    if (!key || key == '(broken sets)') return 'Broken sets';
    return key.split(' + ').map(token => {
        const m = token.match(/^(\S+)(?: x(\d+))?$/);
        if (!m) return token;
        const c = m[1];
        const times = parseInt(m[2] || '1');
        const app = APP_SET[c];
        if (!app) return c;
        const pieces = times * (FOUR_PIECE.includes(c) ? 4 : 2);
        const full = Math.floor(pieces / APP_PIECES[app]);
        const name = SET_LABEL[app] || app;
        if (full < 1) return name + ' (' + pieces + 'pc)';
        return full > 1 ? name + ' x' + full : name;
    }).join(' + ');
}

function codeLabel(c) {
    const app = APP_SET[c];
    return app ? (SET_LABEL[app] || app) : c;
}

// Points above base in gear-score units (same formula the collector used to rank builds)
function gains(stats, base) {
    const v = k => Number(stats[k]) || 0;
    return {
        atk: (v('atk') - base.atk) / base.atk * 100,
        hp: (v('hp') - base.hp) / base.hp * 100,
        def: (v('def') - base.def) / base.def * 100,
        spd: (v('spd') - base.spd) * 2,
        cr: (Math.min(100, v('cr')) - base.cr) * 1.6,
        cd: (Math.min(350, v('cd')) - base.cd) * 8 / 7,
        eff: v('eff') - base.eff,
        res: v('res') - base.res
    };
}

// Picks the target numbers for a tier. Returns {target, source, notes}
function pickTarget(lib, key, tier) {
    const notes = [];
    const variant = (lib.variants || []).find(v => v.sets == key);
    const overall = lib.overall || {};
    const top1Ok = overall.top1 && overall.top1.n >= MIN_TOP1;
    const setName = setsLabel(key);

    if (tier == 'all') {
        if (variant && variant.all) {
            return {target: variant.all, source: setName + ' builds, median (' + variant.all.n + ' builds)', notes: notes};
        }
        return {target: overall.all, source: 'all builds, median (' + overall.all.n + ' builds)', notes: notes};
    }

    if (tier == 'top10') {
        if (variant && variant.top10) {
            return {target: variant.top10, source: setName + ' builds, top 10% (' + variant.top10.n + ' builds)', notes: notes};
        }
        if (variant) notes.push('Too few ' + setName + ' builds for a reliable top 10%, so this uses all builds.');
        return {target: overall.top10, source: 'all builds, top 10% (' + overall.top10.n + ' builds)', notes: notes};
    }

    // top 1%
    if (!top1Ok) {
        notes.push('Only ' + (overall.top1 ? overall.top1.n : 0) + ' builds in the top 1% (small sample), so this uses the top 10%.');
        if (variant && variant.top10) {
            return {target: variant.top10, source: setName + ' builds, top 10% (' + variant.top10.n + ' builds)', notes: notes};
        }
        return {target: overall.top10, source: 'all builds, top 10% (' + overall.top10.n + ' builds)', notes: notes};
    }
    if (variant && variant.top10 && overall.top10) {
        // Keep the set's own stat profile: scale its top 10% by how much the overall top 1% exceeds the overall top 10%
        const t = {n: variant.top10.n};
        for (var k of STATS) {
            const a = Number(overall.top10[k]) || 0;
            const b = Number(overall.top1[k]) || 0;
            const ratio = a > 0 ? b / a : 1;
            t[k] = Math.round((Number(variant.top10[k]) || 0) * ratio);
        }
        t.cr = Math.min(t.cr, 100);
        t.cd = Math.min(t.cd, 350);
        notes.push('Top 1% for ' + setName + ' is estimated from that set\'s top 10%.');
        return {target: t, source: setName + ' builds, top 1% (estimated)', notes: notes};
    }
    if (variant) notes.push('Too few ' + setName + ' builds for a set-specific top 1%, so this uses all builds.');
    return {target: overall.top1, source: 'all builds, top 1% (' + overall.top1.n + ' builds)', notes: notes};
}

// Soft set notes: core sets you are not wearing, rare sets you are wearing
function setNotes(lib, equipment) {
    const notes = [];
    const worn = wornPieces(equipment);
    const use = lib.setUsePct || {};
    for (var c in use) {
        if (use[c] < CORE_SET_PCT) continue;
        const need = FOUR_PIECE.includes(c) ? 4 : 2;
        if ((worn[c] || 0) < need) {
            notes.push(use[c] + '% of builds use ' + codeLabel(c) + '; you are not wearing it.');
        }
    }
    for (var c2 in worn) {
        const need = APP_PIECES[APP_SET[c2]] || 2;
        if (worn[c2] < need) continue;
        const pct = use[c2] || 0;
        if (pct < 1) notes.push('Almost no builds use ' + codeLabel(c2) + '.');
        else if (pct < RARE_SET_PCT) notes.push('Only ' + pct + '% of builds use ' + codeLabel(c2) + '.');
    }
    return notes;
}

// Which hero stat an item stat feeds
const STAT_OF_TYPE = {AttackPercent: 'atk', Attack: 'atk', HealthPercent: 'hp', Health: 'hp', DefensePercent: 'def',
    Defense: 'def', Speed: 'spd', CriticalHitChancePercent: 'cr', CriticalHitDamagePercent: 'cd',
    EffectivenessPercent: 'eff', EffectResistancePercent: 'res'};

// How useful one equipped piece's substats are for this hero, in gear-score units weighted by the hero's priorities.
// Substats only, so all six slots are compared fairly (main stats are checked separately in mainNotes).
function slotValue(item, base, w) {
    if (!item) return 0;
    const units = (type, value) => {
        value = Number(value) || 0;
        switch (type) {
            case 'AttackPercent': return {atk: value};
            case 'Attack': return {atk: value / base.atk * 100};
            case 'HealthPercent': return {hp: value};
            case 'Health': return {hp: value / base.hp * 100};
            case 'DefensePercent': return {def: value};
            case 'Defense': return {def: value / base.def * 100};
            case 'Speed': return {spd: value * 2};
            case 'CriticalHitChancePercent': return {cr: value * 1.6};
            case 'CriticalHitDamagePercent': return {cd: value * 8 / 7};
            case 'EffectivenessPercent': return {eff: value};
            case 'EffectResistancePercent': return {res: value};
            default: return {};
        }
    };
    const parts = (item.substats || []).map(s => units(s.type, s.value));
    var total = 0;
    for (var p of parts) for (var k in p) total += (w[k] || 0) * p[k];
    return total;
}

// Right-side main stats this hero's players hardly invest in
function mainNotes(equipment, w) {
    const notes = [];
    for (var slot of ['Necklace', 'Ring', 'Boots']) {
        const item = equipment && equipment[slot];
        if (!item || !item.main) continue;
        const stat = STAT_OF_TYPE[item.main.type];
        if (stat && !(w[stat] > 0)) {
            notes.push(slot + ' main stat is ' + STAT_NAMES[stat] + ', which this hero\'s players rarely build.');
        }
    }
    return notes;
}

// Does this piece suit a starred hero? Looks at the substats (flat stats count half),
// the main stat on Necklace/Ring/Boots, and whether the hero's players wear this set.
// Generous on purpose: it is a hint for who a piece is for, not a rule.
function suits(item, profile) {
    if (!item || !profile || !profile.w) return false;
    const w = profile.w;
    const useful = type => {
        const stat = STAT_OF_TYPE[type];
        return !!stat && (w[stat] || 0) >= SUIT_MIN_WEIGHT;
    };
    const code = setCode(item.set);
    if (!code || ((profile.setUsePct || {})[code] || 0) < SUIT_MIN_SET_PCT) return false;
    if (['Necklace', 'Ring', 'Boots'].includes(item.gear) && item.main && !useful(item.main.type)) return false;
    const subs = item.substats || [];
    if (!subs.length) return false;
    var count = 0;
    for (var sub of subs) {
        if (useful(sub.type)) count += ['Attack', 'Health', 'Defense'].includes(sub.type) ? 0.5 : 1;
    }
    const need = subs.length >= 4 ? 2.5 : 2;
    return count >= need;
}

const SUB_NAMES = {atk: 'Attack %', hp: 'Health %', def: 'Defense %', spd: 'Speed', cr: 'Crit Chance',
    cd: 'Crit Dmg', eff: 'Effectiveness', res: 'Effect Resist'};

// One summary across all starred heroes: which substats, sets and slots to craft or upgrade for.
// entries: [{report, lib}] ; heroes without a full build count their whole stat profile as still needed.
function craftingFocus(entries) {
    const need = {};
    const sets = {};
    const slots = {};
    var heroes = 0;
    for (var e of entries) {
        const lib = e.lib;
        const r = e.report;
        if (!lib || !lib.priorities) continue;
        heroes++;
        for (var k of STATS) {
            const w = lib.priorities[k] || 0;
            if (!(w > 0)) continue;
            const row = r && r.rows ? r.rows.find(x => x.stat == k) : null;
            const missing = row ? (1 - row.done) : 1;
            need[k] = (need[k] || 0) + w * missing;
        }
        const variant = (r && r.key && (lib.variants || []).find(v => v.sets == r.key)) || (lib.variants || [])[0];
        if (variant) {
            for (var token of variant.sets.split(' + ')) {
                const c = token.split(' ')[0];
                sets[c] = (sets[c] || 0) + 1;
            }
        }
        if (r && r.slots && r.slots.length) {
            const weakest = r.slots[0].slot;
            slots[weakest] = (slots[weakest] || 0) + 1;
        }
    }
    const topStats = Object.keys(need).filter(k => need[k] >= 0.02).sort((a, b) => need[b] - need[a]).slice(0, 4);
    return {
        heroes: heroes,
        stats: topStats.map(k => ({stat: k, name: SUB_NAMES[k], need: Math.round(need[k] * 100) / 100})),
        sets: Object.keys(sets).sort((a, b) => sets[b] - sets[a]).map(c => ({code: c, name: codeLabel(c), count: sets[c]})),
        slots: Object.keys(slots).sort((a, b) => slots[b] - slots[a]).map(sl => ({slot: sl, count: slots[sl]}))
    };
}

// Full report for one hero
function report(hero, lib, tier) {
    const equipment = hero.equipment || {};
    const equipped = SLOTS.filter(s => equipment[s]).length;
    const out = {name: hero.name, heroId: hero.id, equipped: equipped, rows: [], notes: [], warnings: [], slots: [], progress: null};
    if (!lib) {
        out.warnings.push('No hero library data for this hero.');
        return out;
    }
    if (equipped < 6) {
        out.warnings.push('Only ' + equipped + ' of 6 pieces equipped; equip a full set to compare.');
        return out;
    }

    const key = setKey(equipment);
    out.key = key;
    out.sets = setsLabel(key);
    const picked = pickTarget(lib, key, tier);
    out.source = picked.source;
    out.notes = picked.notes.slice();
    out.warnings = setNotes(lib, equipment);
    if (!(lib.variants || []).some(v => v.sets == key)) {
        out.notes.push('Your set combination is not one of this hero\'s common ones, so targets come from all builds.');
    }

    const base = lib.base;
    const w = lib.priorities || {};
    const target = picked.target;
    if (!base || !target) {
        out.warnings.push('Hero library data for this hero is incomplete.');
        return out;
    }

    const now = {};
    for (var k of STATS) now[k] = Number(hero[k]) || 0;
    const gNow = gains(now, base);
    const gTarget = gains(target, base);

    var sumW = 0, sumDone = 0;
    for (var k2 of STATS) {
        if (!(w[k2] > 0)) continue;
        const cap = k2 == 'cr' ? 100 : (k2 == 'cd' ? 350 : Infinity);
        const nowV = Math.min(now[k2], cap);
        const targetV = Math.min(Number(target[k2]) || 0, cap);
        const done = gTarget[k2] > 0 ? Math.max(0, Math.min(1, gNow[k2] / gTarget[k2])) : 1;
        sumW += w[k2];
        sumDone += w[k2] * done;
        out.rows.push({stat: k2, name: STAT_NAMES[k2], weight: w[k2], now: now[k2], target: targetV,
            gap: Math.round(targetV - nowV), done: done});
    }
    out.rows.sort((a, b) => b.weight - a.weight);
    out.progress = sumW > 0 ? Math.round(sumDone / sumW * 100) : null;

    out.slots = SLOTS.map(s => ({slot: s, value: Math.round(slotValue(equipment[s], base, w) * 10) / 10}))
        .sort((a, b) => a.value - b.value);
    out.warnings = out.warnings.concat(mainNotes(equipment, w));
    return out;
}

// ---------- app UI ----------

function exists(name) {
    return typeof global !== 'undefined' && typeof global[name] !== 'undefined';
}

function esc(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function readJSON(key, fallback) {
    try {
        const v = localStorage.getItem(key);
        return v ? JSON.parse(v) : fallback;
    } catch (e) {
        return fallback;
    }
}

function writeJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        console.error('Star heroes: could not store', key, e);
        return false;
    }
}

function validLibrary(data) {
    return data && Array.isArray(data.heroes) && data.heroes.length > 0 &&
        data.heroes.every(h => h && h.name && h.overall && h.base);
}

var library = null;

// Library comes from the file you picked once; if that file changes later, the new version is read
function loadLibrary() {
    const path = readJSON(LIB_PATH_KEY, null);
    if (path) {
        try {
            const fs = require('fs');
            if (fs.existsSync(path)) {
                const data = JSON.parse(fs.readFileSync(path, 'utf8'));
                if (validLibrary(data)) {
                    library = data;
                    writeJSON(LIB_KEY, data);
                    return;
                }
            }
        } catch (e) {
            console.warn('Star heroes: could not re-read library file, using the stored copy', e);
        }
    }
    const stored = readJSON(LIB_KEY, null);
    library = validLibrary(stored) ? stored : null;
}

function libraryFor(name) {
    if (!library) return null;
    return library.heroes.find(h => h.name == name) || null;
}

// If you own two copies of a hero, use the one with a full build and the most CP
function pickHero(heroes, name) {
    const same = heroes.filter(h => h.name == name);
    if (!same.length) return null;
    return same.slice().sort((a, b) => {
        const fa = SLOTS.filter(s => a.equipment && a.equipment[s]).length;
        const fb = SLOTS.filter(s => b.equipment && b.equipment[s]).length;
        return (fb - fa) || ((b.cp || 0) - (a.cp || 0));
    })[0];
}

function heroLabel(name) {
    try {
        if (exists('i18next') && global.i18next.t) return global.i18next.t(name);
    } catch (e) {}
    return name;
}

function ensureSection() {
    if (document.getElementById('starHeroes')) return true;
    const advisor = document.getElementById('upgradeAdvisor');
    if (!advisor || !advisor.parentNode) return false;

    const section = document.createElement('div');
    section.id = 'starHeroes';
    section.style.cssText = 'padding: 8px 4px 16px 4px; color: var(--font-color);';
    section.innerHTML =
        '<div class="panelLabel"><div class="panelLabelText">Star heroes</div></div>' +
        '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin:8px 0;">' +
        '  <select id="starHeroPick" style="min-width:200px"></select>' +
        '  <input type="submit" value="&#9733; Star hero" class="gearPreviewButton" id="starHeroAdd">' +
        '  <span>Compare with <select id="starHeroTier">' +
        '    <option value="all">Median build</option>' +
        '    <option value="top10">Top 10% builds</option>' +
        '    <option value="top1">Top 1% builds</option>' +
        '  </select></span>' +
        '  <span>Fill optimizer at <select id="starHeroFillPct">' +
        '    <option value="100">100%</option><option value="90">90%</option>' +
        '    <option value="80">80%</option><option value="70">70%</option>' +
        '  </select> of target</span>' +
        '  <input type="submit" value="Refresh" class="gearPreviewButton" id="starHeroRefresh">' +
        '  <input type="submit" value="Load hero library file" class="gearPreviewButton" id="starHeroLoad">' +
        '  <input type="file" id="starHeroFile" accept=".json" style="display:none">' +
        '  <span id="starHeroStatus" style="opacity:0.75"></span>' +
        '</div>' +
        '<div style="opacity:0.7; margin-bottom:6px;">Read only: nothing here changes your gear. ' +
        'Library numbers show what other players build, as a general tendency rather than a rule. ' +
        'Heroes furthest from their target are listed first.</div>' +
        '<div id="starHeroFocus" style="margin-bottom:10px;"></div>' +
        '<div id="starHeroCards" style="display:flex; flex-wrap:wrap; gap:12px;"></div>';
    advisor.parentNode.insertBefore(section, advisor.nextSibling);
    return true;
}

var heroesCache = [];
var lastReports = {};

// Optimizer minimum boxes for each stat
const OPTIMIZER_MIN = {atk: 'inputMinAtkLimit', hp: 'inputMinHpLimit', def: 'inputMinDefLimit', spd: 'inputMinSpdLimit',
    cr: 'inputMinCrLimit', cd: 'inputMinCdLimit', eff: 'inputMinEffLimit', res: 'inputMinResLimit'};

// Puts the card's targets into the Optimizer's minimum stat boxes (only stats this hero's players invest in;
// the other stat minimums are cleared). Sets, maximums and everything else are left alone.
function fillOptimizer(name) {
    const r = lastReports[name];
    if (!r || !r.rows.length) return;

    const selector = document.getElementById('inputHeroAdd');
    if (!selector || !document.getElementById(OPTIMIZER_MIN.spd)) {
        alertUser('Could not find the Optimizer tab.');
        return;
    }
    const selected = heroesCache.find(h => h.id == selector.value);
    if (!selected || selected.name != name) {
        alertUser('In the Optimizer tab, select ' + heroLabel(name) + ' first, then click this button again. ' +
            '(Selecting a hero there loads its saved filters, which would replace these numbers.)');
        return;
    }

    const pctSelect = document.getElementById('starHeroFillPct');
    const pct = pctSelect ? (parseInt(pctSelect.value) || 100) : 100;
    for (var stat of STATS) {
        const el = document.getElementById(OPTIMIZER_MIN[stat]);
        if (!el) continue;
        const row = r.rows.find(x => x.stat == stat);
        el.value = row ? String(Math.round(row.target * pct / 100)) : '';
        el.dispatchEvent(new Event('change', {bubbles: true}));
    }

    const tierSelect = document.getElementById('starHeroTier');
    const tierName = tierSelect && tierSelect.selectedIndex >= 0 ? tierSelect.options[tierSelect.selectedIndex].text : '';
    try {
        if (typeof $ !== 'undefined') $('#tab1').trigger('click');
        else document.getElementById('tab1').click();
    } catch (e) {}
    const message = 'Filled optimizer minimums for ' + heroLabel(name) + ' (' + pct + '% of ' + tierName + '). Press Start. ' +
        'If nothing is found, try a lower % or Median.';
    try {
        if (exists('Notifier') && global.Notifier.success) return global.Notifier.success(message);
    } catch (e) {}
    const status = document.getElementById('starHeroStatus');
    if (status) status.textContent = message;
}

function fillPicker() {
    const pick = document.getElementById('starHeroPick');
    if (!pick) return;
    const stars = readJSON(STARS_KEY, []);
    const names = Array.from(new Set(heroesCache.map(h => h.name))).filter(n => !stars.includes(n))
        .sort((a, b) => heroLabel(a).localeCompare(heroLabel(b)));
    pick.innerHTML = '<option value="">Choose a hero to star</option>' +
        names.map(n => '<option value="' + esc(n) + '">' + esc(heroLabel(n)) + (libraryFor(n) ? '' : ' (no library data)') + '</option>').join('');
}

function setStatus() {
    const status = document.getElementById('starHeroStatus');
    if (!status) return;
    if (!library) {
        status.innerHTML = 'No hero library loaded yet. Click "Load hero library file" and pick hero_library_targets.json.';
        return;
    }
    const date = library.created ? String(library.created).slice(0, 10) : 'unknown date';
    status.innerHTML = 'Library: ' + library.heroes.length + ' heroes, collected ' + esc(date);
}

function fmt(stat, value) {
    return PCT_STATS.includes(stat) ? value + '%' : String(value);
}

function progressColor(p) {
    if (p == null) return '#888';
    if (p >= 95) return '#3a9a5b';
    if (p >= 80) return '#b59a2e';
    return '#c0504d';
}

function card(r) {
    const stars = '&#9733;';
    var h = '<div style="width:380px; padding:10px; border:1px solid #666; border-radius:6px; box-sizing:border-box;">';
    h += '<div style="display:flex; justify-content:space-between; align-items:center;">';
    h += '<b>' + stars + ' ' + esc(heroLabel(r.name)) + '</b>';
    h += '<span>';
    if (r.progress != null) {
        h += '<b style="color:' + progressColor(r.progress) + '">' + r.progress + '%</b> of target ';
    }
    h += '<a href="#" data-unstar="' + esc(r.name) + '" title="Remove star" style="margin-left:8px; color:inherit;">&#10005;</a>';
    h += '</span></div>';

    if (r.sets) h += '<div style="opacity:0.8; margin-top:4px;">Wearing: ' + esc(r.sets) + '</div>';
    if (r.source) h += '<div style="opacity:0.8;">Compared with: ' + esc(r.source) + '</div>';

    for (var wmsg of r.warnings) h += '<div style="color:#d9822b; margin-top:4px;">&#9888; ' + esc(wmsg) + '</div>';
    for (var note of r.notes) h += '<div style="opacity:0.7; margin-top:2px; font-size:90%;">' + esc(note) + '</div>';

    if (r.rows.length) {
        h += '<table style="width:100%; margin-top:6px; border-collapse:collapse;">';
        h += '<tr style="opacity:0.7; text-align:right;"><td style="text-align:left">Stat</td><td>Weight</td><td>Now</td><td>Target</td><td>Gap</td></tr>';
        for (var row of r.rows) {
            const ok = row.gap <= 0;
            const gapText = ok ? '&#10003;' : '+' + fmt(row.stat, row.gap);
            h += '<tr style="text-align:right;">' +
                '<td style="text-align:left">' + esc(row.name) + '</td>' +
                '<td>' + Math.round(row.weight * 100) + '%</td>' +
                '<td>' + fmt(row.stat, row.now) + '</td>' +
                '<td>' + fmt(row.stat, row.target) + '</td>' +
                '<td style="color:' + (ok ? '#3a9a5b' : '#c0504d') + '">' + gapText + '</td></tr>';
        }
        h += '</table>';
        h += '<div style="opacity:0.6; font-size:85%; margin-top:2px;">Weight = how much this hero\'s players invest in the stat. Crit Chance counts up to 100%, Crit Dmg up to 350%.</div>';
    }

    if (r.slots.length) {
        const weakest = r.slots[0];
        h += '<div style="margin-top:6px;">Weakest piece for this hero: <b>' + esc(weakest.slot) + '</b></div>';
        h += '<div style="opacity:0.7; font-size:90%;">Substat usefulness for this hero: ' +
            r.slots.map(s => esc(s.slot) + ' ' + s.value).join(' &middot; ') + '</div>';
    }
    if (r.rows.length) {
        h += '<div style="margin-top:8px;"><input type="submit" value="Fill optimizer minimums" class="gearPreviewButton" data-fill="' +
            esc(r.name) + '" title="Select this hero in the Optimizer tab first, then click"></div>';
    }
    h += '</div>';
    return h;
}

function focusHtml(f) {
    if (!f || !f.heroes) return '';
    var h = '<div style="padding:10px; border:1px solid #666; border-radius:6px; max-width:780px;">';
    h += '<b>Crafting and upgrade focus</b> <span style="opacity:0.7">(all ' + f.heroes + ' starred heroes with library data)</span>';
    if (f.stats.length) {
        h += '<div style="margin-top:4px;">Most needed substats: <b>' + f.stats.map(x => esc(x.name)).join(', ') + '</b></div>';
    }
    if (f.sets.length) {
        h += '<div>Sets your stars use: ' + f.sets.map(x => esc(x.name) + ' (' + x.count + ')').join(', ') + '</div>';
    }
    if (f.slots.length) {
        h += '<div>Weakest slots: ' + f.slots.map(x => esc(x.slot) + ' (' + x.count + ')').join(', ') + '</div>';
    }
    h += '<div style="opacity:0.6; font-size:85%; margin-top:2px;">Substats are ranked by how far your stars are from their target, weighted by how much each hero relies on the stat. ' +
        'Sets are each hero\'s current combination if it is a common one, otherwise their most popular one.</div>';
    h += '</div>';
    return h;
}

// Starred heroes with library data, for the upgrade list's star tags and allowance
function starProfiles() {
    try {
        if (!library) loadLibrary();
        return readJSON(STARS_KEY, []).map(name => {
            const lib = libraryFor(name);
            return lib ? {name: name, label: heroLabel(name), w: lib.priorities, setUsePct: lib.setUsePct} : null;
        }).filter(x => x);
    } catch (e) {
        console.error('Star heroes: could not read profiles', e);
        return [];
    }
}

// Tells the upgrade list that stars changed, so its star tags update
function announce() {
    try {
        document.dispatchEvent(new Event('starHeroesChanged'));
    } catch (e) {}
}

async function refresh() {
    try {
        if (!ensureSection()) return;
        loadLibrary();
        setStatus();
        if (!exists('Api')) return;

        const response = await Api.getAllHeroes();
        heroesCache = (response && response.heroes) || [];
        fillPicker();

        const tierSelect = document.getElementById('starHeroTier');
        const tier = tierSelect ? tierSelect.value : 'top10';
        const stars = readJSON(STARS_KEY, []);
        const cards = document.getElementById('starHeroCards');
        if (!cards) return;

        const focus = document.getElementById('starHeroFocus');
        if (!stars.length) {
            if (focus) focus.innerHTML = '';
            cards.innerHTML = '<div style="opacity:0.7">No star heroes yet. Pick a hero above and click "Star hero".</div>';
            return;
        }

        const reports = stars.map(name => {
            const hero = pickHero(heroesCache, name);
            if (!hero) return {name: name, rows: [], notes: [], slots: [], progress: null,
                warnings: ['This hero is not in your hero list right now.']};
            return report(hero, libraryFor(name), tier);
        });
        reports.sort((a, b) => (a.progress == null ? 999 : a.progress) - (b.progress == null ? 999 : b.progress));
        lastReports = {};
        for (var rep of reports) lastReports[rep.name] = rep;
        if (focus) focus.innerHTML = focusHtml(craftingFocus(reports.map(r => ({report: r, lib: libraryFor(r.name)}))));
        cards.innerHTML = reports.map(card).join('');
    } catch (e) {
        console.error('Star heroes: refresh failed', e);
        const cards = document.getElementById('starHeroCards');
        if (cards) cards.innerHTML = '<div style="color:#c0504d">Star heroes could not be drawn: ' + esc(e && e.message || e) + '</div>';
    }
}

function setup() {
    try {
        if (!ensureSection()) return;

        const tierSelect = document.getElementById('starHeroTier');
        tierSelect.value = readJSON(TIER_KEY, 'top10');
        tierSelect.addEventListener('change', () => {
            writeJSON(TIER_KEY, tierSelect.value);
            refresh();
        });

        const pctSelect = document.getElementById('starHeroFillPct');
        pctSelect.value = String(readJSON(FILL_PCT_KEY, 100));
        pctSelect.addEventListener('change', () => writeJSON(FILL_PCT_KEY, parseInt(pctSelect.value) || 100));

        document.getElementById('starHeroAdd').addEventListener('click', () => {
            const pick = document.getElementById('starHeroPick');
            if (!pick || !pick.value) return;
            const stars = readJSON(STARS_KEY, []);
            if (!stars.includes(pick.value)) stars.push(pick.value);
            writeJSON(STARS_KEY, stars);
            refresh();
            announce();
        });

        document.getElementById('starHeroCards').addEventListener('click', event => {
            const fill = event.target && event.target.closest ? event.target.closest('[data-fill]') : null;
            if (fill) {
                event.preventDefault();
                fillOptimizer(fill.getAttribute('data-fill'));
                return;
            }
            const link = event.target && event.target.closest ? event.target.closest('[data-unstar]') : null;
            if (!link) return;
            event.preventDefault();
            const name = link.getAttribute('data-unstar');
            writeJSON(STARS_KEY, readJSON(STARS_KEY, []).filter(n => n != name));
            refresh();
            announce();
        });

        document.getElementById('starHeroRefresh').addEventListener('click', () => refresh());

        const fileInput = document.getElementById('starHeroFile');
        document.getElementById('starHeroLoad').addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const data = JSON.parse(reader.result);
                    if (!validLibrary(data)) {
                        alertUser('That file does not look like hero_library_targets.json.');
                        return;
                    }
                    writeJSON(LIB_KEY, data);
                    if (file.path) writeJSON(LIB_PATH_KEY, file.path);
                    library = data;
                    refresh();
                    announce();
                } catch (e) {
                    alertUser('Could not read that file: ' + (e && e.message || e));
                }
                fileInput.value = '';
            };
            reader.readAsText(file);
        });

        const onShow = () => setTimeout(() => refresh(), 80);
        const label = document.getElementById('tab5label');
        if (label) label.addEventListener('click', onShow);
        const radio = document.getElementById('tab5');
        if (radio) radio.addEventListener('change', onShow);
    } catch (e) {
        console.error('Star heroes: setup failed', e);
    }
}

function alertUser(message) {
    try {
        if (exists('Notifier') && global.Notifier.warn) return global.Notifier.warn(message);
    } catch (e) {}
    const status = document.getElementById('starHeroStatus');
    if (status) status.textContent = message;
}

module.exports = {
    setup: setup,
    refresh: refresh,
    // for tests
    setKey: setKey,
    setsLabel: setsLabel,
    gains: gains,
    pickTarget: pickTarget,
    setNotes: setNotes,
    slotValue: slotValue,
    report: report,
    pickHero: pickHero,
    suits: suits,
    craftingFocus: craftingFocus,
    starProfiles: starProfiles
};
