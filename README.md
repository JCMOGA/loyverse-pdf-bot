# Loyverse PDF Bot — shaxsiy Telegram bot + Mini App (1 filial)

Loyverse’dagi bitta filial uchun **faqat sizga** xizmat qiladigan Telegram bot va Mini App:

- **Tovarlar** — barcha tovarlar (variantlari bilan), filial narxi va ombor qoldigʻi; qidiruv, filtrlar,
  belgilash (bitta, bir nechta yoki «Barchasini tanlash») va **«PDF qilish»** — tanlangan tovarlardan
  toza jadval koʻrinishidagi PDF chatga fayl boʻlib keladi.
- **Oylik statistika** — joriy va oʻtgan oy: asosiy koʻrsatkichlar, toʻlov turlari, top tovarlar,
  kunlik savdo va **«Statistika PDF»**.
- Eksport faqat **PDF** (CSV/JSON/XLSX yoʻq).

Stack: Node.js 24 + TypeScript, [grammY](https://grammy.dev), Fastify, Telegram Mini App (TypeScript,
freymvorksiz), Puppeteer + Chromium + pdf-lib (PDF), Docker Compose + Caddy (avtomatik HTTPS).

---

## Mundarija

1. [Imkoniyatlar](#1-imkoniyatlar)
2. [Xavfsizlik](#2-xavfsizlik)
3. [Arxitektura va papka strukturasi](#3-arxitektura-va-papka-strukturasi)
4. [Tayyorgarlik (token, ID, domen)](#4-tayyorgarlik)
5. [VPS’da ishga tushirish](#5-vpsda-ishga-tushirish)
6. [Foydalanish](#6-foydalanish)
7. [Boshqaruv: loglar, yangilash, zaxira](#7-boshqaruv)
8. [Loyverse integratsiyasi](#8-loyverse-integratsiyasi)
9. [Statistika taʼriflari](#9-statistika-tariflari)
10. [Sozlamalar (.env)](#10-sozlamalar-env)
11. [Resurslar (2 vCPU / 4 GB)](#11-resurslar-2-vcpu--4-gb)
12. [Muammolar va yechimlar](#12-muammolar-va-yechimlar)
13. [Lokal ishlab chiqish va testlar](#13-lokal-ishlab-chiqish-va-testlar)

---

## 1. Imkoniyatlar

### Mini App → «Tovarlar»
- Loyverse’dan **barcha** tovarlar pagination bilan olinadi (har sahifa 250 ta), har bir variant alohida qator.
- Filial boʻyicha narx (filialga xos narx boʻlsa — oʻsha), erkin narxli tovarlar «erkin narx» deb koʻrsatiladi.
- Ombor qoldigʻi va holati: **⚠ kam qoldiq** (Loyverse’dagi «Low stock» chegarasi), **✕ tugagan** (≤ 0),
  «kuzatilmaydi» (qoldiq yuritilmaydigan tovarlar).
- Qidiruv: nomi, variant, SKU, shtrix-kod, kategoriya boʻyicha; `oʻ/gʻ` ning barcha yozilishlari
  (`oʻ`, `o'`, `o‘`, `` o` ``) bir xil topiladi.
- Filtrlar: kategoriya, qoldiq holati; saralash: nomi, qoldiq, narx.
- Belgilash: bitta/bir nechta checkbox, **«Barchasini tanlash (N)»** — joriy filtrdagi barcha tovarlar
  (ekranda chizilmaganlari ham), «Faqat tanlanganlar» koʻrinishi.
- **«PDF qilish (N)»** (Telegram’ning pastki tugmasi) — PDF bir necha soniyada chatga keladi.
  «PDF’da tannarx» belgilansa, tannarx va tannarx summasi ustunlari qoʻshiladi (albom formatda).

### Mini App → «Oylik statistika»
- Oxirgi 13 oydan istalgani; joriy oy **oʻtgan oyning xuddi shu davri** bilan taqqoslanadi
  (masalan 1–20-dekabr 15:04 ↔ 1–20-noyabr 15:04), oʻtgan oyning toʻliq natijasi ham koʻrsatiladi.
- Asosiy koʻrsatkichlar (sof savdo, yalpi foyda, cheklar soni, oʻrtacha chek), barcha koʻrsatkichlar
  roʻyxati, toʻlov turlari, top tovarlar (joriy/oldingi oy), kunlik savdo.
- **«Statistika PDF — Oy»** — taqqoslash jadvali, toʻlov turlari, top N tovar (ikkala oy), kunlik savdo.

### Bot buyruqlari
| Buyruq | Vazifasi |
|---|---|
| `/start` | Salomlashish, «Mini App’ni ochish» tugmasi; chatdagi «Ochish» menyu tugmasi sozlanadi |
| `/stats` | Joriy oy xulosasi + «Dekabr 2026 PDF», «Noyabr 2026 PDF» tugmalari |
| `/help` | Qisqa yoʻriqnoma |

PDF’lar: A4, UTF-8 (lotin, kirill, `oʻ gʻ ʼ` belgilari), har sahifada jadval sarlavhasi takrorlanadi,
pastida «Sahifa X / Y».

---

## 2. Xavfsizlik

| Himoya | Qanday amalga oshirilgan |
|---|---|
| Faqat bitta foydalanuvchi | Bot faqat `ALLOWED_TELEGRAM_USER_ID` dan kelgan xabar/tugmalarga javob beradi; boshqalarga **hech narsa** yubormaydi (faqat logga yozadi). Guruh/kanalga qoʻshilsa — darhol chiqib ketadi. |
| Mini App API | Har bir `/api/*` soʻrovi Telegram `initData` imzosi (HMAC-SHA256, bot tokeni asosida) bilan tekshiriladi + muddati (standart 24 soat) + user ID. Brauzerda toʻgʻridan-toʻgʻri ochilsa ishlamaydi. Auth hook marshrut darajasida ulangan — `/%61pi/...` kabi kodlangan yoʻllar bilan chetlab oʻtib boʻlmaydi (testlar bor). |
| PDF qayerga ketadi | Faqat sizning shaxsiy chatingizga (`ALLOWED_TELEGRAM_USER_ID`); chat ID soʻrovdan olinmaydi. |
| Menyu va buyruqlar | `setMyCommands` va «Ochish» menyu tugmasi faqat sizning chatingiz uchun oʻrnatiladi. |
| Sirlar | Faqat `.env` da (`chmod 600`); loglarda tokenlar `[yashirilgan]` boʻlib chiqadi; `.env` Docker image’ga kirmaydi (`.dockerignore`). |
| Konteyner | root emas (`node`), faqat oʻqiladigan fayl tizimi, `cap_drop: ALL`, `no-new-privileges`, 3000-port tashqariga ochilmaydi — faqat Caddy (HTTPS) orqali. |
| Veb | CSP (`script-src 'self' https://telegram.org`), `nosniff`, `no-referrer`, HSTS; Mini App’da `innerHTML` ishlatilmaydi. |
| PDF renderer | Chromium sahifasida JavaScript oʻchirilgan, barcha tashqi soʻrovlar bloklangan, matnlar HTML-escape qilinadi. |

> Loyverse tokeni hisobingizga toʻliq kirish huquqini beradi — uni hech kimga bermang, gitga qoʻshmang.
> Shubha boʻlsa, Loyverse’da tokenni oʻchirib, yangisini yarating.

---

## 3. Arxitektura va papka strukturasi

```
 Siz (Telegram)
   │  /start, /stats, tugmalar             ┌──────────────────────── Docker Compose ───────────────────────┐
   ├────────────── long polling ──────────►│  app (Node.js)                                                 │
   │                                       │   ├─ grammY bot ──────────┐                                    │
   │  Mini App (HTTPS)                     │   ├─ Fastify API ─────────┼─► servislar (SWR kesh) ─► Loyverse │
   └──► caddy :443 ──► app:3000 ──────────►│   │  (initData auth)      │      ├─ katalog                API  │
                                           │   └─ statik Mini App      │      └─ cheklar keshi (disk)   v1.0 │
                                           │                           └─► PDF (Chromium) ─► sendDocument   │
                                           │  caddy (Let’s Encrypt)                          ─► sizning chat│
                                           └────────────────────────────────────────────────────────────────┘
```

```
loyverse-pdf-bot/
├── .env.example            # sozlamalar namunasi (cp .env.example .env)
├── .dockerignore  .gitignore
├── Caddyfile               # HTTPS reverse proxy (domen .env dagi PUBLIC_DOMAIN dan)
├── Dockerfile              # multi-stage: build → runtime (chromium + Noto/DejaVu shriftlar)
├── docker-compose.yml      # app + caddy, resurs limitlari, xavfsizlik sozlamalari
├── package.json  package-lock.json  tsconfig.json
├── scripts/
│   └── build-webapp.mjs    # Mini App: esbuild → public/ (xesh bilan keshlash)
├── src/
│   ├── index.ts            # kirish nuqtasi: servislar, bot, HTTP, graceful shutdown
│   ├── config.ts           # .env validatsiyasi (zod)
│   ├── logger.ts           # pino (sirlarni yashiradi)
│   ├── loyverse/
│   │   ├── client.ts       # yagona fasad: qaysi maʼlumot qayerdan olinadi
│   │   ├── library.ts      # bob6664569/loyverse ustidagi adapter (+ kamchiliklari yopilgan)
│   │   ├── http.ts         # oʻz typed klient: /merchant/, /stores, /receipts
│   │   ├── types.ts        # rasmiy OpenAPI’dan toʻliq tiplar
│   │   ├── retry.ts        # 429/5xx qayta urinish, cursor pagination
│   │   ├── rate-limiter.ts # 300 soʻrov / 5 daqiqa limitiga rioya
│   │   └── errors.ts       # xatolar va foydalanuvchiga tushunarli matnlar
│   ├── services/
│   │   ├── catalog.ts      # tovar+variant+qoldiq → jadval, kesh
│   │   ├── receipts-store.ts # cheklarni oylar boʻyicha inkremental sinxron + disk kesh
│   │   ├── stats.ts        # oylik koʻrsatkichlar
│   │   ├── months.ts       # oy oynalari (Asia/Tashkent)
│   │   ├── reports.ts      # PDF yasash va chatga yuborish
│   │   └── swr-cache.ts    # stale-while-revalidate kesh
│   ├── pdf/
│   │   ├── renderer.ts     # Puppeteer + Chromium: navbat, katta jadval boʻlaklab, pdf-lib bilan birlashtirish
│   │   ├── catalog-template.ts  stats-template.ts  html.ts
│   ├── telegram/
│   │   ├── bot.ts          # grammY: kirish nazorati, buyruqlar, PDF yuborish
│   │   ├── init-data.ts    # Mini App initData imzosini tekshirish
│   │   └── messages.ts     # bot matnlari
│   ├── http/
│   │   └── server.ts       # Fastify: /api/*, statik Mini App, xavfsizlik sarlavhalari
│   └── shared/             # server va Mini App uchun umumiy: DTO tiplari, formatlash, metrikalar
├── webapp/                 # Telegram Mini App (TypeScript, freymvorksiz)
│   ├── index.html  styles.css  tsconfig.json
│   └── src/  main.ts  products.ts  stats.ts  api.ts  dom.ts  telegram.ts
└── test/                   # Node test runner: auth, initData, statistika, katalog, kesh, retry…
```

---

## 4. Tayyorgarlik

### 4.1. Telegram bot
1. [@BotFather](https://t.me/BotFather) → `/newbot` → nom va username bering → **token**ni saqlang (`BOT_TOKEN`).
2. `/setjoingroups` → botingizni tanlang → **Disable** (bot guruhlarga qoʻshilmasin).
3. Boshqa sozlama shart emas: Mini App tugmasi va buyruqlar menyusini bot oʻzi faqat sizning chatingiz uchun sozlaydi.

### 4.2. Telegram user ID
[@userinfobot](https://t.me/userinfobot) (yoki @getmyid_bot) ga istalgan xabar yuboring → `Id: 123456789` — bu `ALLOWED_TELEGRAM_USER_ID`.

### 4.3. Loyverse API token
Loyverse Back Office → **Integrations → Access tokens** →
[r.loyverse.com/dashboard/#/integrations/tokens](https://r.loyverse.com/dashboard/#/integrations/tokens) →
**+ Add access token** → nom bering → **Save** → tokenni nusxalang (`LOYVERSE_API_TOKEN`).

### 4.4. Domen
Telegram Mini App faqat **HTTPS** bilan ishlaydi. Domen yoki subdomen oling va DNS’da A-yozuv qoʻshing:

```
bot.example.uz.   A   <VPS IP manzili>
```

VPS’da **80** va **443** portlar ochiq boʻlishi kerak (Caddy Let’s Encrypt sertifikatini oʻzi oladi va yangilaydi).

---

## 5. VPS’da ishga tushirish

Ubuntu 22.04/24.04 yoki Debian 12/13, 2 vCPU / 4 GB RAM. Quyidagi buyruqlar VPS’da bajariladi.

Docker va Compose plaginini oʻrnatish (oʻrnatilmagan boʻlsa):

```bash
curl -fsSL https://get.docker.com | sudo sh
```

Loyiha papkasini VPS’ga koʻchiring (oʻz kompyuteringizdan; yoki `git clone`):

```bash
scp -r loyverse-pdf-bot root@<VPS_IP>:/opt/
```

Papkaga oʻting:

```bash
cd /opt/loyverse-pdf-bot
```

Sozlamalar faylini yarating va himoyalang:

```bash
cp .env.example .env && chmod 600 .env
```

`.env` ni toʻldiring: `BOT_TOKEN`, `LOYVERSE_API_TOKEN`, `ALLOWED_TELEGRAM_USER_ID`, `PUBLIC_DOMAIN`:

```bash
nano .env
```

Yigʻish va ishga tushirish (birinchi marta ~3–6 daqiqa):

```bash
docker compose up -d --build
```

Holatni tekshirish (`app` — `healthy`, `caddy` — `running`):

```bash
docker compose ps
```

Loglar:

```bash
docker compose logs -f app
```

Muvaffaqiyatli ishga tushganda logda quyidagilar boʻladi:
`Loyverse ulanishi tekshirildi`, `Telegram bot ishga tushdi`, `Cheklar sinxronlandi`.

Keyin botga **`/start`** yuboring → «📱 Mini App’ni ochish» tugmasi yoki chat pastidagi **«Ochish»** menyusi.

---

## 6. Foydalanish

**Tovarlar PDF:** Mini App → «Tovarlar» → qidiring/filtrlang → checkbox bilan belgilang yoki
«Barchasini tanlash» → pastdagi **«PDF qilish (N)»** → PDF shu chatga keladi.
Filtr bilan tanlangan boʻlsa, filtr matni PDF sarlavhasida koʻrsatiladi.

**Statistika PDF:** Mini App → «Oylik statistika» → oyni tanlang → **«Statistika PDF — Oy»**;
yoki botda `/stats` → «… PDF» tugmasi.

**Yangilash:** maʼlumotlar keshda turadi (tovarlar 2 daqiqa, statistika 5 daqiqa). Darhol yangilash
uchun Mini App’dagi **↻** tugmasini bosing.

---

## 7. Boshqaruv

Qayta ishga tushirish:

```bash
docker compose restart app
```

Kodni yangilash (yangi fayllarni koʻchirgandan yoki `git pull` dan keyin):

```bash
docker compose up -d --build
```

Toʻxtatish:

```bash
docker compose down
```

Cheklar keshini tozalash (masalan Loyverse’da eski cheklar oʻzgartirilgan boʻlsa) — fayllarni oʻchirish:

```bash
docker compose run --rm --entrypoint sh app -c 'rm -rf /app/data/receipts'
```

…va xotiradagi keshni ham tashlash uchun ilovani qayta ishga tushirish (oylar keyingi soʻrovda Loyverse’dan qayta yuklanadi):

```bash
docker compose restart app
```

Eski Docker image’larni tozalash:

```bash
docker image prune -f
```

Zaxira nusxa shart emas: ilova faqat Loyverse’dan oʻqiydi, disk keshi istalgan payt qayta tiklanadi.
Faqat `.env` faylini xavfsiz joyda saqlang.

---

## 8. Loyverse integratsiyasi

Rasmiy Loyverse API v1.0 (`https://api.loyverse.com/v1.0`) ishlatiladi. `bob6664569/loyverse`
(npm `loyverse@0.1.7`) kutubxonasi mavjud joylarda ishlatilgan, yetishmagan joylar oʻz typed klient bilan yopilgan:

| Maʼlumot | Manba | Endpoint |
|---|---|---|
| Tovarlar + variantlar | `bob6664569/loyverse` → `items.list` | `GET /items` |
| Kategoriyalar | `bob6664569/loyverse` → `categories.list` | `GET /categories` |
| Ombor qoldiqlari | `bob6664569/loyverse` → `inventory.getLevels` | `GET /inventory?store_ids=` |
| Biznes nomi, valyuta | **oʻz klient** (kutubxonada yoʻq) | `GET /merchant/` |
| Filiallar | **oʻz klient** (kutubxonada yoʻq) | `GET /stores` |
| Cheklar (sotuv/qaytarish) | **oʻz klient** (kutubxonada yoʻq) | `GET /receipts` |

**Kutubxonada aniqlangan kamchiliklar va yechimlar** (`src/loyverse/library.ts`):

| # | Kamchilik (`loyverse@0.1.7`) | Yechim |
|---|---|---|
| 1 | `categories.listAll()` / `inventory.listAll()` hech narsa qaytarmaydi — umumiy `paginate()` doim `.items` kalitini oʻqiydi | Bitta sahifali `list()`/`getLevels()` + oʻz cursor sikli |
| 2 | `inventory.getLevels()` tipida `cursor` yoʻq | Parametrlar tipi kengaytirilgan |
| 3 | Qayta urinish faqat 429 uchun; 5xx, JSON boʻlmagan javob, tarmoq xatolari qayta urinilmaydi; timeout yoʻq | Har sahifa `withRetry` bilan (5xx/tarmoq: 1s, 2s, 4s…; 429: `Retry-After` yoki 5s, 10s…) |
| 4 | Hisob boʻyicha **300 soʻrov / 300 s** limitiga oldindan rioya qilinmaydi | `request()` meros orqali oʻralib, oʻz klient bilan **umumiy** limiterdan oʻtadi (280/300 s) |
| 5 | Item/Variant tiplari toʻliq emas; Receipt/Store/Merchant umuman yoʻq (README’da bor, kodda yoʻq) | Rasmiy OpenAPI’dan toʻliq tiplar (`types.ts`) + oʻz klient (`http.ts`) |

**Cheklar sinxroni** (`src/services/receipts-store.ts`):
- Har oy alohida yuklanadi va diskka yoziladi: `data/receipts/<store_id>/<YYYY-MM>.json` (0600).
- Keyingi soʻrovlarda faqat oʻzgarganlar olinadi (`updated_at_min`, 10 daqiqa ustma-ust).
- Oy tugagach yana **3 kun** kutiladi (oflayn kassalar kech sinxronlanishi mumkin), keyin oy «yopiladi»
  va Loyverse’dan qayta soʻralmaydi (↻ bilan majburan yangilash mumkin).
- Vaqtlar UTC’da keladi, hisob-kitob `APP_TIMEZONE` (standart `Asia/Tashkent`) boʻyicha.

---

## 9. Statistika taʼriflari

Loyverse’ning «Savdo xulosasi» (Sales summary) hisobotiga mos:

| Koʻrsatkich | Formula |
|---|---|
| Yalpi savdo | SALE cheklari qatorlarining `gross_total_money` yigʻindisi (modifikatorlar bilan, chegirma va qoʻshiladigan soliqsiz) |
| Qaytarishlar | REFUND cheklari qatorlarining `gross_total_money` yigʻindisi |
| Chegirmalar | SALE chegirmalari − REFUND chegirmalari |
| **Sof savdo** | Yalpi savdo − Qaytarishlar − Chegirmalar |
| Tannarx | SALE `cost_total` − REFUND `cost_total` |
| **Yalpi foyda** | Sof savdo − Tannarx; **Marja** = Yalpi foyda / Sof savdo |
| Oʻrtacha chek | SALE cheklarining sof savdosi / SALE cheklar soni |
| Toʻlov turlari | Toʻlov summalari (qaytarishlar ayiriladi) |
| Top tovarlar | Variant boʻyicha sof savdo; ulush — oy sof savdosidagi foizi |

Bekor qilingan (`cancelled_at`) cheklar hisobga olinmaydi. Ranglar: yashil — yaxshi oʻzgarish,
qizil — yomon (masalan qaytarishlar oʻsishi), kulrang — neytral (chegirma, tannarx); har doim ▲/▼ belgisi bilan.

---

## 10. Sozlamalar (.env)

| Oʻzgaruvchi | Majburiy | Standart | Izoh |
|---|---|---|---|
| `BOT_TOKEN` | ✅ | — | @BotFather tokeni |
| `LOYVERSE_API_TOKEN` | ✅ | — | Loyverse access token |
| `ALLOWED_TELEGRAM_USER_ID` | ✅ | — | Yagona ruxsat etilgan foydalanuvchi |
| `PUBLIC_DOMAIN` | ✅ | — | Mini App domeni (Caddy HTTPS shu domen uchun) |
| `WEBAPP_URL` | | `https://PUBLIC_DOMAIN/` | Mini App manzili boshqacha boʻlsa |
| `LOYVERSE_STORE_ID` | | yagona/eng birinchi doʻkon | Bir nechta doʻkon boʻlsa — filial ID |
| `APP_TIMEZONE` | | `Asia/Tashkent` | Oy va kun chegaralari |
| `CURRENCY_LABEL` | | Loyverse valyutasi (UZS → «soʻm») | |
| `TOP_PRODUCTS_LIMIT` | | `20` | 5..100 |
| `CATALOG_CACHE_TTL_SEC` | | `120` | Tovarlar keshi |
| `STATS_CACHE_TTL_SEC` | | `300` | Statistika keshi |
| `INIT_DATA_MAX_AGE_SEC` | | `86400` | Mini App sessiyasi muddati |
| `LOG_LEVEL` | | `info` | `debug` — batafsil |

Filial ID’sini bilish: bir nechta doʻkon boʻlsa, ilova logida ogohlantirish chiqadi va
`LOYVERSE_STORE_ID` ni koʻrsatish taklif qilinadi; ID’lar Loyverse Back Office → Stores sahifasida
yoki `docker compose logs app` da koʻrinadi.

---

## 11. Resurslar (2 vCPU / 4 GB)

- `app`: limit **1.5 CPU / 2 GB** (Node heap ≤ 768 MB), `caddy`: **0.5 CPU / 256 MB**.
- Chromium faqat PDF yasash paytida ishga tushadi, 90 s boʻsh tursa yopiladi; bir vaqtda bitta PDF (navbat).
- Chromium chop etishda xotira sahifalar soniga proporsional (~4 MB/sahifa), shuning uchun katta katalog
  **1000 qatorlik boʻlaklarda** chiziladi va `pdf-lib` bilan bitta PDF’ga birlashtiriladi; sahifa raqamlari
  («Sahifa X / Y») butun hujjat boʻyicha uzluksiz. Bitta PDF’ga maksimal 20 000 qator.
- Docker image ≈ 1,4 GB (shundan Chromium ≈ 0,7 GB). Loglar aylanadi (10 MB × 3 fayl).

Docker’da (`--memory 2g --cpus 1.5`, faqat oʻqiladigan FS) oʻlchangan natijalar, katalog — tannarx bilan (albom):

| Holat | Vaqt | Sahifa / hajm | Konteyner xotirasi (eng yuqori) |
|---|---|---|---|
| Ishga tushish (`/healthz` javob bergunicha), boʻsh holat | ~0,6 s | — | ~70–100 MB |
| Katalog PDF, 108 qator (Chromium sovuq start bilan) | ~0,6 s | 6 sahifa | ~290 MB |
| Katalog PDF, 1 000 qator | ~1 s | 51 sahifa, 0,27 MB | ~420 MB |
| Katalog PDF, 2 500 qator (3 boʻlak) | ~5 s | 126 sahifa, 0,6 MB | ~440 MB |
| Katalog PDF, 7 000 qator (7 boʻlak) | ~13 s | 351 sahifa, 1,7 MB | ~460 MB |
| Katalog PDF, 20 000 qator (20 boʻlak) | ~30 s | 1 001 sahifa, 5 MB | ~540 MB |
| Statistika PDF | 0,2–0,3 s | 4 sahifa, ~0,3 MB | — |
| `docker stop` | ~0,9 s | — | — |

Boʻlaksiz (bitta hujjat) 7 000 qatorli jadval 2 GB limitda Chromium’ni yiqitardi («Printing failed») —
boʻlaklash aynan shu uchun.

---

## 12. Muammolar va yechimlar

| Belgi | Sabab va yechim |
|---|---|
| Mini App oq ekran / ochilmaydi | DNS A-yozuvi VPS IP’siga qaratilganini, 80/443 ochiqligini tekshiring: `docker compose logs caddy`. Mini App’ni faqat bot tugmasi orqali oching. |
| «Avtorizatsiya xatosi» | Mini App brauzerda emas, Telegram ichida ochilishi kerak. `BOT_TOKEN` oʻzgargan boʻlsa — Mini App’ni yopib qayta oching. VPS soati toʻgʻri ekanini tekshiring (`timedatectl`). |
| «Sessiya eskirgan» | Mini App’ni yopib, qayta oching (`INIT_DATA_MAX_AGE_SEC`). |
| «Sizga ruxsat berilmagan» | `ALLOWED_TELEGRAM_USER_ID` notoʻgʻri — @userinfobot’dan tekshiring, `.env` ni tuzatib `docker compose up -d`. |
| Bot javob bermaydi | Logda `409 Conflict` boʻlsa — shu token bilan boshqa joyda bot ishlayapti (faqat bitta nusxa). User ID’ni tekshiring. |
| «Loyverse API token notoʻgʻri» (401) | Tokenni Loyverse’da qayta yarating, `.env` ni yangilang. |
| 402 (Payment required) | Loyverse obunasi/integratsiya toʻlovini tekshiring. |
| 429 (Rate limit) | Ilova oʻzi kutib qayta urinadi; boshqa integratsiyalar ham shu tokenni ishlatayotgan boʻlishi mumkin. |
| Boshqa filial maʼlumoti chiqyapti | `LOYVERSE_STORE_ID` ni kerakli filial ID’siga qoʻying. |
| `.env sozlamalarida xato` | Xabarda qaysi oʻzgaruvchi notoʻgʻri ekani yozilgan — tuzating. |

---

## 13. Lokal ishlab chiqish va testlar

Talab: Node.js ≥ 22.12 (tavsiya 24), Chrome yoki Chromium (yoʻli avtomatik topiladi yoki `CHROMIUM_PATH`).

Bogʻliqliklarni oʻrnatish (Puppeteer’ning oʻz brauzerini yuklamasdan):

```bash
PUPPETEER_SKIP_DOWNLOAD=1 npm install
```

Testlar (auth, initData, statistika, katalog, kesh, retry…):

```bash
npm test
```

Tiplarni tekshirish (server + Mini App + testlar):

```bash
npm run typecheck
```

Ishlab chiqish rejimi (`.env` kerak; Mini App uchun HTTPS tunnel, masalan `cloudflared tunnel --url http://localhost:3000`,
va `WEBAPP_URL` ni tunnel manziliga qoʻying):

```bash
npm run dev
```

Docker’siz production build:

```bash
npm run build && npm start
```
