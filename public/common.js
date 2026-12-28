// Shared helpers for all modes: interface text, storage, server calls, audio, screens.

// ── Interface text (each screen is shown in its reader's language) ──────────
export const STR = {
    en: {
        hold: 'Hold to talk', tapToStop: 'Tap to stop', listening: 'Listening…', translating: 'Translating…',
        typeHere: 'Type here…', nothingHeard: "Didn't catch that, try again", error: 'Something went wrong',
        retry: 'Retry', interrupted: 'Interrupted', micDenied: 'Microphone is blocked. Allow it in the browser settings.',
        empty: 'Hold 🎙 and speak, or tap ⌨ to type', play: 'Play aloud', edit: 'Edit', check: 'Check meaning',
        readAloud: 'Read aloud automatically', keyboard: 'Type',
        tagline: 'Talk across languages', chooseMode: 'How do you want to talk?',
        modePhone: 'One phone', modePhoneDesc: 'Two people, one phone on the table',
        modeRoom: 'Room', modeRoomDesc: 'Everyone on their own phone, join by QR code',
        modeLive: 'Live captions', modeLiveDesc: 'Listens continuously and translates while someone speaks',
        haveCode: 'Got a room code?', join: 'Join', back: 'Back', changeMode: 'Change mode',
        settings: 'Settings', switchLayout: 'Switch layout', clear: 'Clear conversation', clearConfirm: 'Clear the conversation?',
        you: 'You', otherPerson: 'Other person', language: 'Language', gender: 'Gender', man: 'Man', woman: 'Woman',
        genderHint: 'Gender is optional. It makes Russian grammar right (я пошёл / я пошла).',
        layout: 'Layout', faceToFace: '⇅ Face to face (phone on the table)', sideBySide: '⇆ Side by side', startTalking: 'Start talking',
        accessCode: 'Enter the access code', continue: 'Continue', wrongCode: 'Wrong code', cannotReach: 'Cannot reach the server',
        myLanguage: 'My language', yourName: 'Your name (optional)', createRoom: 'Create room', startLive: 'Start live captions',
        joinRoom: 'Join room', invite: 'Invite', scanToJoin: 'Scan with the phone camera to join', share: 'Share',
        copyLink: 'Copy link', copied: 'Link copied', people: 'People', waitingOthers: 'Waiting for others… tap Invite.',
        leave: 'Leave', leaveConfirm: 'Leave this room?', roomGone: 'This room no longer exists', roomFull: 'This room is full',
        reconnecting: 'Reconnecting…', speakerLang: "Speaker's language", start: 'Start listening', stop: 'Stop',
        liveWaiting: 'Waiting for the speaker to start…', liveIdleHost: 'Choose the speaker’s language and press Start',
        liveStopped: 'Live captions stopped', liveTimeLimit: 'Live captions stopped after the time limit',
        liveHint: 'Put the phone near the person speaking',
        modeSolo: 'Private translator', modeSoloDesc: 'Follow a talk or presentation in your own language, just for you',
        soloHint: 'Sit close to the speaker or a loudspeaker and keep the screen on. Use earphones for 🔊.',
        soloLeave: 'Stop listening? The text stays saved on this device.', soloEnded: 'The session has ended. Your text is saved on this device.',
        soloStopped: 'Listening stopped. Press Start to continue.', soloTimeLimit: 'Time limit reached. Press Start to continue.',
        savedTalks: 'Saved talks (only on this device)', saveText: 'Save the text', nothingToSave: 'Nothing to save yet', copyText: 'Copy text',
        textCopied: 'Text copied', download: 'Download', delete: 'Delete', deleteTalkConfirm: 'Delete this talk?',
        storageFull: 'No space left on this device: the text is no longer being saved',
    },
    ru: {
        hold: 'Удерживай и говори', tapToStop: 'Нажми, чтобы закончить', listening: 'Слушаю…', translating: 'Перевожу…',
        typeHere: 'Пиши здесь…', nothingHeard: 'Ничего не слышно, попробуй ещё раз', error: 'Что-то пошло не так',
        retry: 'Повторить', interrupted: 'Прервано', micDenied: 'Микрофон заблокирован. Разреши его в настройках браузера.',
        empty: 'Удерживай 🎙 и говори или нажми ⌨, чтобы писать', play: 'Озвучить', edit: 'Исправить', check: 'Проверить смысл',
        readAloud: 'Читать вслух автоматически', keyboard: 'Написать',
        tagline: 'Общайся на любом языке', chooseMode: 'Как будем общаться?',
        modePhone: 'Один телефон', modePhoneDesc: 'Двое, один телефон на столе',
        modeRoom: 'Комната', modeRoomDesc: 'Каждый со своего телефона, вход по QR-коду',
        modeLive: 'Живые субтитры', modeLiveDesc: 'Слушает без перерыва и переводит прямо во время речи',
        haveCode: 'Есть код комнаты?', join: 'Войти', back: 'Назад', changeMode: 'Сменить режим',
        settings: 'Настройки', switchLayout: 'Сменить расположение', clear: 'Очистить разговор', clearConfirm: 'Очистить разговор?',
        you: 'Ты', otherPerson: 'Собеседник', language: 'Язык', gender: 'Пол', man: 'Мужчина', woman: 'Женщина',
        genderHint: 'Пол указывать необязательно. Он нужен для правильной грамматики (я пошёл / я пошла).',
        layout: 'Расположение', faceToFace: '⇅ Лицом к лицу (телефон на столе)', sideBySide: '⇆ Рядом', startTalking: 'Начать разговор',
        accessCode: 'Введи код доступа', continue: 'Продолжить', wrongCode: 'Неверный код', cannotReach: 'Нет связи с сервером',
        myLanguage: 'Мой язык', yourName: 'Твоё имя (необязательно)', createRoom: 'Создать комнату', startLive: 'Запустить субтитры',
        joinRoom: 'Войти в комнату', invite: 'Пригласить', scanToJoin: 'Отсканируй камерой телефона, чтобы войти', share: 'Поделиться',
        copyLink: 'Скопировать ссылку', copied: 'Ссылка скопирована', people: 'Участники', waitingOthers: 'Ждём остальных… нажми «Пригласить».',
        leave: 'Выйти', leaveConfirm: 'Выйти из комнаты?', roomGone: 'Этой комнаты больше нет', roomFull: 'Комната заполнена',
        reconnecting: 'Переподключение…', speakerLang: 'Язык говорящего', start: 'Начать слушать', stop: 'Стоп',
        liveWaiting: 'Ждём, когда говорящий начнёт…', liveIdleHost: 'Выбери язык говорящего и нажми «Начать»',
        liveStopped: 'Субтитры остановлены', liveTimeLimit: 'Субтитры остановлены: время вышло',
        liveHint: 'Положи телефон рядом с тем, кто говорит',
        modeSolo: 'Личный переводчик', modeSoloDesc: 'Следи за выступлением или презентацией на своём языке, только для тебя',
        soloHint: 'Сядь поближе к выступающему или к колонке и не выключай экран. Для 🔊 нужны наушники.',
        soloLeave: 'Закончить слушать? Текст останется на этом устройстве.', soloEnded: 'Сеанс завершён. Текст сохранён на этом устройстве.',
        soloStopped: 'Прослушивание остановлено. Нажми «Начать», чтобы продолжить.', soloTimeLimit: 'Время вышло. Нажми «Начать», чтобы продолжить.',
        savedTalks: 'Сохранённые выступления (только на этом устройстве)', saveText: 'Сохранить текст', nothingToSave: 'Пока нечего сохранять',
        copyText: 'Скопировать текст', textCopied: 'Текст скопирован', download: 'Скачать', delete: 'Удалить',
        deleteTalkConfirm: 'Удалить это выступление?', storageFull: 'На устройстве нет места: текст больше не сохраняется',
    },
    hu: {
        hold: 'Tartsd és beszélj', tapToStop: 'Koppints a befejezéshez', listening: 'Hallgatom…', translating: 'Fordítom…',
        typeHere: 'Írj ide…', nothingHeard: 'Nem hallottam semmit, próbáld újra', error: 'Valami hiba történt',
        retry: 'Újra', interrupted: 'Megszakadt', micDenied: 'A mikrofon le van tiltva. Engedélyezd a böngésző beállításaiban.',
        empty: 'Tartsd lenyomva a 🎙 gombot és beszélj, vagy koppints a ⌨ gombra az íráshoz', play: 'Felolvasás', edit: 'Javítás',
        check: 'Jelentés ellenőrzése', readAloud: 'Automatikus felolvasás', keyboard: 'Írás',
        tagline: 'Beszélgess nyelvi korlátok nélkül', chooseMode: 'Hogyan szeretnétek beszélgetni?',
        modePhone: 'Egy telefon', modePhoneDesc: 'Ketten, egy telefon az asztalon',
        modeRoom: 'Szoba', modeRoomDesc: 'Mindenki a saját telefonján, csatlakozás QR-kóddal',
        modeLive: 'Élő felirat', modeLiveDesc: 'Folyamatosan figyel, és beszéd közben fordít',
        haveCode: 'Van szobakódod?', join: 'Csatlakozás', back: 'Vissza', changeMode: 'Mód váltása',
        settings: 'Beállítások', switchLayout: 'Elrendezés váltása', clear: 'Beszélgetés törlése', clearConfirm: 'Törlöd a beszélgetést?',
        you: 'Te', otherPerson: 'A másik fél', language: 'Nyelv', gender: 'Nem', man: 'Férfi', woman: 'Nő',
        genderHint: 'A nem megadása nem kötelező. Az orosz nyelvtanhoz kell (я пошёл / я пошла).',
        layout: 'Elrendezés', faceToFace: '⇅ Szemben (telefon az asztalon)', sideBySide: '⇆ Egymás mellett', startTalking: 'Beszélgetés indítása',
        accessCode: 'Add meg a hozzáférési kódot', continue: 'Tovább', wrongCode: 'Hibás kód', cannotReach: 'A szerver nem érhető el',
        myLanguage: 'Az én nyelvem', yourName: 'A neved (nem kötelező)', createRoom: 'Szoba létrehozása', startLive: 'Élő felirat indítása',
        joinRoom: 'Belépés a szobába', invite: 'Meghívás', scanToJoin: 'Olvasd be a telefon kamerájával a csatlakozáshoz', share: 'Megosztás',
        copyLink: 'Link másolása', copied: 'Link másolva', people: 'Résztvevők', waitingOthers: 'Várjuk a többieket… koppints a Meghívásra.',
        leave: 'Kilépés', leaveConfirm: 'Kilépsz a szobából?', roomGone: 'Ez a szoba már nem létezik', roomFull: 'A szoba megtelt',
        reconnecting: 'Újracsatlakozás…', speakerLang: 'A beszélő nyelve', start: 'Figyelés indítása', stop: 'Leállítás',
        liveWaiting: 'Várjuk, hogy a beszélő elkezdje…', liveIdleHost: 'Válaszd ki a beszélő nyelvét, és nyomd meg az Indítást',
        liveStopped: 'Az élő felirat leállt', liveTimeLimit: 'Az élő felirat leállt, mert lejárt az idő',
        liveHint: 'Tedd a telefont a beszélő közelébe',
        modeSolo: 'Személyes tolmács', modeSoloDesc: 'Kövess egy előadást a saját nyelveden, csak neked',
        soloHint: 'Ülj közel az előadóhoz vagy egy hangszóróhoz, és hagyd bekapcsolva a képernyőt. A 🔊 funkcióhoz használj fülhallgatót.',
        soloLeave: 'Befejezed a figyelést? A szöveg ezen az eszközön megmarad.',
        soloEnded: 'A munkamenet véget ért. A szöveget elmentettük ezen az eszközön.',
        soloStopped: 'A figyelés leállt. A folytatáshoz nyomd meg az Indítást.', soloTimeLimit: 'Lejárt az idő. A folytatáshoz nyomd meg az Indítást.',
        savedTalks: 'Mentett előadások (csak ezen az eszközön)', saveText: 'Szöveg mentése', nothingToSave: 'Még nincs mit menteni',
        copyText: 'Szöveg másolása', textCopied: 'Szöveg másolva', download: 'Letöltés', delete: 'Törlés', deleteTalkConfirm: 'Törlöd ezt az előadást?',
        storageFull: 'Nincs több hely az eszközön: a szöveg mentése leállt',
    },
    hy: {
        hold: 'Պահիր ու խոսիր', tapToStop: 'Սեղմիր՝ ավարտելու համար', listening: 'Լսում եմ…', translating: 'Թարգմանում եմ…',
        typeHere: 'Գրիր այստեղ…', nothingHeard: 'Ոչինչ չլսվեց, փորձիր նորից', error: 'Ինչ-որ բան սխալ գնաց',
        retry: 'Կրկնել', interrupted: 'Ընդհատվեց', micDenied: 'Միկրոֆոնը արգելափակված է։ Թույլատրիր այն դիտարկիչի կարգավորումներում։',
        empty: 'Պահիր 🎙 կոճակը և խոսիր, կամ սեղմիր ⌨՝ գրելու համար', play: 'Լսել', edit: 'Ուղղել', check: 'Ստուգել իմաստը',
        readAloud: 'Ավտոմատ ընթերցում', keyboard: 'Գրել',
        tagline: 'Խոսիր առանց լեզվական խոչընդոտների', chooseMode: 'Ինչպե՞ս ենք խոսելու',
        modePhone: 'Մեկ հեռախոս', modePhoneDesc: 'Երկու հոգի, մեկ հեռախոս սեղանին',
        modeRoom: 'Սենյակ', modeRoomDesc: 'Յուրաքանչյուրն իր հեռախոսով, միացում QR կոդով',
        modeLive: 'Կենդանի ենթագրեր', modeLiveDesc: 'Անընդհատ լսում է և թարգմանում խոսքի ընթացքում',
        haveCode: 'Ունե՞ս սենյակի կոդ', join: 'Միանալ', back: 'Հետ', changeMode: 'Փոխել ռեժիմը',
        settings: 'Կարգավորումներ', switchLayout: 'Փոխել դասավորությունը', clear: 'Մաքրել զրույցը', clearConfirm: 'Մաքրե՞լ զրույցը',
        you: 'Դու', otherPerson: 'Զրուցակից', language: 'Լեզու', gender: 'Սեռ', man: 'Տղամարդ', woman: 'Կին',
        genderHint: 'Սեռը պարտադիր չէ։ Այն պետք է ռուսերենի ճիշտ քերականության համար (я пошёл / я пошла)։',
        layout: 'Դասավորություն', faceToFace: '⇅ Դեմ առ դեմ (հեռախոսը սեղանին)', sideBySide: '⇆ Կողք կողքի', startTalking: 'Սկսել զրույցը',
        accessCode: 'Մուտքագրիր մուտքի կոդը', continue: 'Շարունակել', wrongCode: 'Սխալ կոդ', cannotReach: 'Սերվերի հետ կապ չկա',
        myLanguage: 'Իմ լեզուն', yourName: 'Քո անունը (պարտադիր չէ)', createRoom: 'Ստեղծել սենյակ', startLive: 'Սկսել ենթագրերը',
        joinRoom: 'Միանալ սենյակին', invite: 'Հրավիրել', scanToJoin: 'Սկանավորիր հեռախոսի տեսախցիկով՝ միանալու համար', share: 'Կիսվել',
        copyLink: 'Պատճենել հղումը', copied: 'Հղումը պատճենված է', people: 'Մասնակիցներ', waitingOthers: 'Սպասում ենք մյուսներին… սեղմիր «Հրավիրել»։',
        leave: 'Դուրս գալ', leaveConfirm: 'Դուրս գա՞լ սենյակից', roomGone: 'Այս սենյակն այլևս գոյություն չունի', roomFull: 'Սենյակը լիքն է',
        reconnecting: 'Վերամիացում…', speakerLang: 'Խոսողի լեզուն', start: 'Սկսել լսել', stop: 'Կանգնեցնել',
        liveWaiting: 'Սպասում ենք, որ խոսողը սկսի…', liveIdleHost: 'Ընտրիր խոսողի լեզուն և սեղմիր «Սկսել»',
        liveStopped: 'Ենթագրերը դադարեցվեցին', liveTimeLimit: 'Ենթագրերը դադարեցվեցին՝ ժամանակը սպառվեց',
        liveHint: 'Հեռախոսը դիր խոսողի մոտ',
        modeSolo: 'Անձնական թարգմանիչ', modeSoloDesc: 'Հետևիր ելույթին կամ շնորհանդեսին քո լեզվով, միայն քեզ համար',
        soloHint: 'Նստիր խոսողին կամ բարձրախոսին մոտ և մի՛ անջատիր էկրանը։ 🔊-ի համար օգտագործիր ականջակալ։',
        soloLeave: 'Ավարտե՞լ լսելը։ Տեքստը կմնա այս սարքում։', soloEnded: 'Նիստն ավարտվեց։ Տեքստը պահված է այս սարքում։',
        soloStopped: 'Լսելը դադարեց։ Շարունակելու համար սեղմիր «Սկսել»։', soloTimeLimit: 'Ժամանակը սպառվեց։ Շարունակելու համար սեղմիր «Սկսել»։',
        savedTalks: 'Պահված ելույթներ (միայն այս սարքում)', saveText: 'Պահել տեքստը', nothingToSave: 'Դեռ պահելու բան չկա', copyText: 'Պատճենել տեքստը',
        textCopied: 'Տեքստը պատճենված է', download: 'Ներբեռնել', delete: 'Ջնջել', deleteTalkConfirm: 'Ջնջե՞լ այս ելույթը',
        storageFull: 'Սարքում տեղ չկա. տեքստն այլևս չի պահվում',
    },
};

export const t = (lang, key) => STR[lang]?.[key] ?? STR.en[key] ?? key;

/** Fill every [data-i18n] element inside root with text in `lang`. */
export function applyI18n(root, lang) {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(lang, el.dataset.i18n);
    for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(lang, el.dataset.i18nPlaceholder);
}

// ── Storage ──────────────────────────────────────────────────────────────────
export const store = {
    get(key, fallback) {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? fallback;
        } catch {
            return fallback;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch {
            return false; // storage full or disabled: the app still works
        }
    },
    remove(key) {
        try {
            localStorage.removeItem(key);
        } catch { /* ignore */ }
    },
};

// ── Server config & languages ────────────────────────────────────────────────
export const cfg = { langs: {}, authRequired: false };
export const flag = (code) => cfg.langs[code]?.flag ?? '';
export const native = (code) => cfg.langs[code]?.native ?? code;

/** The language the interface is shown in when no person is known yet. */
export function uiLang() {
    const saved = store.get('hh.uiLang', null);
    if (saved && STR[saved]) return saved;
    const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
    return STR[nav] ? nav : 'en';
}
export const setUiLang = (lang) => STR[lang] && store.set('hh.uiLang', lang);

// ── DOM ──────────────────────────────────────────────────────────────────────
export const $ = (sel, root = document) => root.querySelector(sel);

/** Tiny element builder. Children may be strings (set as text, never HTML). */
export function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat().filter((c) => c != null && c !== false));
    return el;
}

let toastTimer = 0;
export function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

const SCREENS = ['gate', 'modes', 'setup', 'convo', 'profile', 'room'];
export function show(id) {
    for (const s of SCREENS) $(`#${s}`).classList.toggle('hidden', s !== id);
    if (id === 'convo' || id === 'room') keepAwake();
    else releaseWake();
}

// ── Server calls ─────────────────────────────────────────────────────────────
export class AuthError extends Error {}

let accessCode = store.get('hh.code', '');
let onAuthRequired = () => {};
export const setAuthHandler = (fn) => (onAuthRequired = fn);

export async function checkAccessCode(code) {
    const res = await fetch('/api/session', { headers: { 'x-access-code': code } }).catch(() => null);
    if (res?.ok) {
        accessCode = code;
        store.set('hh.code', code);
    }
    return res ? res.status : 0;
}
export const hasAccessCode = () => Boolean(accessCode);
export const getAccessCode = () => accessCode;

/** fetch() for access-code protected endpoints. */
export async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (accessCode) headers['x-access-code'] = accessCode;
    const res = await fetch(path, { ...opts, headers });
    if (res.status === 401) {
        onAuthRequired();
        throw new AuthError('Access code required');
    }
    return res;
}

export const jsonBody = (body, headers = {}) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
});

/** Feed each NDJSON line of a streamed response to onEvent as it arrives. */
export async function readNdjson(res, onEvent) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) onEvent(JSON.parse(line));
        }
    }
    if (buf.trim()) onEvent(JSON.parse(buf));
}

// ── Audio output ─────────────────────────────────────────────────────────────
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
export const player = () => $('#player');

// iOS only allows audio that was started from a tap; this "unlocks" the player once.
let audioUnlocked = false;
export function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    const p = player();
    p.src = SILENT_WAV;
    p.play().catch(() => {});
}

/**
 * Plays text aloud, one item after another.
 * @param {(text: string, lang: string) => Promise<Response>} fetchAudio
 */
export function createSpeaker(fetchAudio) {
    const cache = new Map();
    const queue = [];
    let busy = false;

    async function urlFor(text, lang) {
        const key = `${lang}:${text}`;
        if (!cache.has(key)) {
            const res = await fetchAudio(text, lang);
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'TTS failed');
            cache.set(key, URL.createObjectURL(await res.blob()));
        }
        return cache.get(key);
    }

    async function next() {
        if (busy || !queue.length) return;
        busy = true;
        const { text, lang, onError, maxWaiting } = queue.shift();
        try {
            const p = player();
            p.src = await urlFor(text, lang);
            p.playbackRate = maxWaiting && queue.length ? 1.25 : 1; // more is waiting: catch up
            await p.play();
            await new Promise((r) => {
                p.onended = r;
                p.onerror = r;
                p.onpause = r;
            });
        } catch (err) {
            if (!(err instanceof AuthError)) onError?.(err);
        }
        busy = false;
        next();
    }

    return {
        /** Play now, interrupting anything queued. */
        play(text, lang, onError) {
            queue.length = 0;
            player().pause();
            queue.push({ text, lang, onError });
            busy = false;
            next();
        },
        /** Play after whatever is already playing. With `maxWaiting`, skips the oldest waiting texts when falling behind. */
        enqueue(text, lang, onError, { maxWaiting = 0 } = {}) {
            queue.push({ text, lang, onError, maxWaiting });
            if (maxWaiting) queue.splice(0, queue.length - maxWaiting);
            next();
        },
        stop() {
            queue.length = 0;
            player().pause();
        },
    };
}

// ── Screen wake lock ─────────────────────────────────────────────────────────
let wakeLock = null;
let wantWake = false;
export async function keepAwake() {
    wantWake = true;
    try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', () => (wakeLock = null));
        }
    } catch { /* not supported or refused: fine */ }
}
export function releaseWake() {
    wantWake = false;
    wakeLock?.release().catch(() => {});
    wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantWake) keepAwake();
});

/** Language choice buttons (flag + native name). */
export function langButtons(selected, onPick, { disabled = [] } = {}) {
    return Object.entries(cfg.langs).map(([code, l]) =>
        h('button', {
            class: 'choice', type: 'button', 'aria-pressed': String(selected === code), disabled: disabled.includes(code),
            onclick: () => onPick(code),
        }, h('span', { class: 'flag' }, l.flag), l.native,
        l.native !== l.name ? h('span', { class: 'hint-text', style: 'margin:0 0 0 auto' }, l.name) : null),
    );
}

export function genderButtons(lang, selected, onPick) {
    return [['', '—'], ['m', `♂ ${t(lang, 'man')}`], ['f', `♀ ${t(lang, 'woman')}`]].map(([g, label]) =>
        h('button', { class: 'choice small', type: 'button', 'aria-pressed': String(selected === g), onclick: () => onPick(g) }, label),
    );
}
