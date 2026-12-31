// Civil-date timezone, Hijri calendar, prayer calculation & day-bucket utilities.
import {
  DAY_MS,
  HIJRI_CONFIG,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  OBLIGATORY_PRAYER_IDS,
  NAWAFIL_ALERT_STATION_IDS,
  isAlertPrefEnabled,
  isPlainRecord,
  normalizeUiDigits
} from "./state.js";

// --- Civil-date timezone & prayer calculation settings utilities ---
/**
 * Zero-dependency client-side civil-date timezone utility module.
 * Uses native Intl.DateTimeFormat (formatToParts) with per-IANA-timezone
 * formatter caching and pure UTC civil-date arithmetic.
 */

const DATE_PARTS_CACHE = new Map();
const DATETIME_PARTS_CACHE = new Map();
const VALID_TZ_CACHE = new Map();
const CIVIL_DATE_MINUTE_CACHE = new Map();
const CIVIL_DATE_CACHE_MAX = 64;
let localDatePartsFmt = null;
let localDateTimePartsFmt = null;
// Precomputed IANA timezone offset/DST rule table (2024-2035 inclusive) for zero-Intl hot paths
const TZ_WIN_START_MS = 1704067200000;
const TZ_WIN_END_MS = 2082758400000;
const TZ_PREFIXES = ["Africa/", "America/", "Antarctica/", "Arctic/", "Asia/", "Atlantic/", "Australia/", "Europe/", "Indian/", "Pacific/"];
const TZ_RULE_TABLE = [[0,"0/Abidjan,0/Accra,0/Bamako,0/Banjul,0/Bissau,0/Conakry,0/Dakar,0/Freetown,0/Lome,0/Monrovia,0/Nouakchott,0/Ouagadougou,0/Sao_Tome,1/Danmarkshavn,5/Reykjavik,5/St_Helena"],[180,"0/Addis_Ababa,0/Asmara,0/Asmera,0/Dar_es_Salaam,0/Djibouti,0/Kampala,0/Mogadishu,0/Nairobi,2/Syowa,4/Aden,4/Amman,4/Baghdad,4/Bahrain,4/Damascus,4/Kuwait,4/Qatar,4/Riyadh,7/Istanbul,7/Kirov,7/Minsk,7/Moscow,7/Simferopol,7/Volgograd,8/Antananarivo,8/Comoro,8/Mayotte"],[60,"0/Algiers,0/Bangui,0/Brazzaville,0/Douala,0/Kinshasa,0/Lagos,0/Libreville,0/Luanda,0/Malabo,0/Ndjamena,0/Niamey,0/Porto-Novo,0/Tunis"],[120,"0/Blantyre,0/Bujumbura,0/Gaborone,0/Harare,0/Johannesburg,0/Juba,0/Khartoum,0/Kigali,0/Lubumbashi,0/Lusaka,0/Maputo,0/Maseru,0/Mbabane,0/Tripoli,0/Windhoek,7/Kaliningrad"],["3c;3kso:50,5tyc:3c,5eho:50,5tyc:3c,5eho:50,5tyc:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5tyc:3c,5eho:50,5tyc:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c,5m9o:50,5m6c:3c","0/Cairo"],["1o;24rc:0,12w0:1o,9q00:0,1ao0:1o,9q00:0,12w0:1o,5m6c:0","0/Casablanca,0/El_Aaiun"],["1o;2s1o:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o,4r40:3c,6hc0:1o,4r40:3c,6hc0:1o,4r40:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o,4jc0:3c,6p40:1o","0/Ceuta,3/Longyearbyen,7/Amsterdam,7/Andorra,7/Belgrade,7/Berlin,7/Bratislava,7/Brussels,7/Budapest,7/Busingen,7/Copenhagen,7/Gibraltar,7/Ljubljana,7/Luxembourg,7/Madrid,7/Malta,7/Monaco,7/Oslo,7/Paris,7/Podgorica,7/Prague,7/Rome,7/San_Marino,7/Sarajevo,7/Skopje,7/Stockholm,7/Tirane,7/Vaduz,7/Vatican,7/Vienna,7/Warsaw,7/Zagreb,7/Zurich"],["-go;2580:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,43to:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,43to:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go,3w1o:-f0,7cec:-go","1/Adak"],["-f0;256c:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,43to:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,43to:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0,3w1o:-dc,7cec:-f0","1/Anchorage,1/Juneau,1/Metlakatla,1/Nome,1/Sitka,1/Yakutat"],[-240,"1/Anguilla,1/Antigua,1/Aruba,1/Barbados,1/Blanc-Sablon,1/Boa_Vista,1/Campo_Grande,1/Caracas,1/Cuiaba,1/Curacao,1/Dominica,1/Grenada,1/Guadeloupe,1/Guyana,1/Kralendijk,1/La_Paz,1/Lower_Princes,1/Manaus,1/Marigot,1/Martinique,1/Montserrat,1/Port_of_Spain,1/Porto_Velho,1/Puerto_Rico,1/Santo_Domingo,1/St_Barthelemy,1/St_Kitts,1/St_Lucia,1/St_Thomas,1/St_Vincent,1/Tortola"],[-180,"1/Araguaina,1/Argentina/Buenos_Aires,1/Argentina/Catamarca,1/Argentina/Cordoba,1/Argentina/Jujuy,1/Argentina/La_Rioja,1/Argentina/Mendoza,1/Argentina/Rio_Gallegos,1/Argentina/Salta,1/Argentina/San_Juan,1/Argentina/San_Luis,1/Argentina/Tucuman,1/Argentina/Ushuaia,1/Bahia,1/Belem,1/Buenos_Aires,1/Catamarca,1/Cayenne,1/Cordoba,1/Fortaleza,1/Jujuy,1/Maceio,1/Mendoza,1/Montevideo,1/Paramaribo,1/Punta_Arenas,1/Recife,1/Santarem,1/Sao_Paulo,2/Palmer,2/Rothera,5/Stanley"],["-50;2kd0:-6o,61to:-50","1/Asuncion"],[-360,"1/Bahia_Banderas,1/Belize,1/Chihuahua,1/Costa_Rica,1/El_Salvador,1/Guatemala,1/Managua,1/Merida,1/Mexico_City,1/Monterrey,1/Regina,1/Swift_Current,1/Tegucigalpa,9/Galapagos"],[-300,"1/Bogota,1/Cancun,1/Cayman,1/Coral_Harbour,1/Eirunepe,1/Guayaquil,1/Jamaica,1/Lima,1/Panama,1/Rio_Branco"],["-bo;2530:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,43to:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,43to:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0,7cec:-bo","1/Boise,1/Cambridge_Bay,1/Ciudad_Juarez,1/Denver"],["-a0;251c:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,43to:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,43to:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c,7cec:-a0","1/Chicago,1/Indiana/Knox,1/Indiana/Tell_City,1/Matamoros,1/Menominee,1/North_Dakota/Beulah,1/North_Dakota/Center,1/North_Dakota/New_Salem,1/Ojinaga,1/Rankin_Inlet,1/Resolute"],["-50;2zx0:-6o,4r5o:-50","1/Coyhaique"],[-420,"1/Creston,1/Dawson,1/Dawson_Creek,1/Fort_Nelson,1/Hermosillo,1/Mazatlan,1/Phoenix,1/Whitehorse"],["-8c;24zo:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,43to:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,43to:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c,3w1o:-6o,7cec:-8c","1/Detroit,1/Grand_Turk,1/Indiana/Indianapolis,1/Indiana/Marengo,1/Indiana/Petersburg,1/Indiana/Vevay,1/Indiana/Vincennes,1/Indiana/Winamac,1/Indianapolis,1/Iqaluit,1/Kentucky/Louisville,1/Kentucky/Monticello,1/Louisville,1/Nassau,1/New_York,1/Port-au-Prince,1/Toronto"],["-bo;2530:-a0,7cec:-bo,3w1o:-a0,7cec:-bo,3w1o:-a0","1/Edmonton,1/Inuvik"],["-6o;24y0:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,43to:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,43to:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o,3w1o:-50,7cec:-6o","1/Glace_Bay,1/Goose_Bay,1/Halifax,1/Moncton,1/Thule,5/Bermuda"],["-3c;2s1o:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c","1/Godthab,1/Nuuk"],["-8c;24wc:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,43s0:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,43s0:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c,3w00:-6o,7cg0:-8c","1/Havana"],["-dc;254o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,43to:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,43to:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc","1/Los_Angeles,1/Tijuana"],["-50;24wc:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,43to:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,43to:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50,3w1o:-3c,7cec:-50","1/Miquelon"],[-120,"1/Noronha,5/South_Georgia"],["-50;2zx0:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6p2c:-6o,4jdo:-50,6p2c:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6hac:-6o,4r5o:-50,6p2c:-6o,4jdo:-50","1/Santiago"],["-1o;99do:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6hc0:-3c,4r40:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c,4jc0:-1o,6p40:-3c","1/Scoresbysund"],["-5u;24x6:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,43to:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,43to:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u,3w1o:-46,7cec:-5u","1/St_Johns"],["-dc;254o:-bo,7cec:-dc,3w1o:-bo,7cec:-dc,3w1o:-bo","1/Vancouver"],["-a0;251c:-8c,7cec:-a0,3w1o:-8c,7cec:-a0,3w1o:-8c","1/Winnipeg"],[480,"2/Casey,4/Brunei,4/Hong_Kong,4/Irkutsk,4/Kuala_Lumpur,4/Kuching,4/Macau,4/Makassar,4/Manila,4/Shanghai,4/Singapore,4/Taipei,4/Ulaanbaatar,6/Perth"],[420,"2/Davis,4/Bangkok,4/Barnaul,4/Ho_Chi_Minh,4/Hovd,4/Jakarta,4/Krasnoyarsk,4/Novokuznetsk,4/Novosibirsk,4/Phnom_Penh,4/Pontianak,4/Saigon,4/Tomsk,4/Vientiane,8/Christmas"],[600,"2/DumontDUrville,4/Ust-Nera,4/Vladivostok,6/Brisbane,6/Lindeman,9/Chuuk,9/Guam,9/Port_Moresby,9/Saipan,9/Truk"],["ic;2zeo:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5u00:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5m80:ic,5m80:go,5u00:ic","2/Macquarie,6/Hobart,6/Melbourne,6/Sydney"],[300,"2/Mawson,2/Vostok,4/Aqtau,4/Aqtobe,4/Ashgabat,4/Atyrau,4/Dushanbe,4/Karachi,4/Oral,4/Qyzylorda,4/Samarkand,4/Tashkent,4/Yekaterinburg,8/Kerguelen,8/Maldives"],["lo;2zbc:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5m80:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5eg0:lo,5u00:k0,5m80:lo","2/McMurdo,9/Auckland"],["0;2s1o:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0,4r40:3c,6hc0:0,4r40:3c,6hc0:0,4r40:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0,4jc0:3c,6p40:0","2/Troll"],["a0;1ue0:8c","4/Almaty,4/Qostanay"],[720,"4/Anadyr,4/Kamchatka,9/Fiji,9/Funafuti,9/Kwajalein,9/Majuro,9/Nauru,9/Tarawa,9/Wake,9/Wallis"],[240,"4/Baku,4/Dubai,4/Muscat,4/Tbilisi,4/Yerevan,7/Astrakhan,7/Samara,7/Saratov,7/Ulyanovsk,8/Mahe,8/Mauritius,8/Reunion"],["3c;2rwo:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c","4/Beirut"],[360,"4/Bishkek,4/Dhaka,4/Omsk,4/Thimphu,4/Urumqi,8/Chagos"],[330,"4/Calcutta,4/Colombo,4/Kolkata"],[540,"4/Chita,4/Dili,4/Jayapura,4/Khandyga,4/Pyongyang,4/Seoul,4/Tokyo,4/Yakutsk,9/Palau"],["3c;2s1o:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c,4r40:50,6hc0:3c,4r40:50,6hc0:3c,4r40:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c,4jc0:50,6p40:3c","4/Famagusta,4/Nicosia,7/Athens,7/Bucharest,7/Chisinau,7/Helsinki,7/Kiev,7/Kyiv,7/Mariehamn,7/Riga,7/Sofia,7/Tallinn,7/Vilnius"],["3c;3e80:50,5tyc:3c,56po:50,61qc:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4r5o:50,6hac:3c,4r5o:50,6hac:3c,4r5o:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c,4jdo:50,6p2c:3c","4/Gaza,4/Hebron"],["3c;2ps0:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c,4oxo:50,6jic:3c,4oxo:50,6jic:3c,4oxo:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c,4h5o:50,6rac:3c","4/Jerusalem"],[270,"4/Kabul"],[345,"4/Kathmandu,4/Katmandu"],[660,"4/Magadan,4/Sakhalin,4/Srednekolymsk,9/Bougainville,9/Efate,9/Guadalcanal,9/Kosrae,9/Noumea,9/Pohnpei,9/Ponape"],[390,"4/Rangoon,4/Yangon,8/Cocos"],[210,"4/Tehran"],["-1o;2s1o:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o,4r40:0,6hc0:-1o,4r40:0,6hc0:-1o,4r40:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o,4jc0:0,6p40:-1o","5/Azores"],["0;2s1o:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0,4r40:1o,6hc0:0,4r40:1o,6hc0:0,4r40:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0,4jc0:1o,6p40:0","5/Canary,5/Faeroe,5/Faroe,5/Madeira,7/Dublin,7/Guernsey,7/Isle_of_Man,7/Jersey,7/Lisbon,7/London"],[-60,"5/Cape_Verde"],["hi;2zfi:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5u00:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5m80:hi,5m80:fu,5u00:hi","6/Adelaide,6/Broken_Hill"],[570,"6/Darwin"],[525,"6/Eucla"],["ic;2zd0:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5u0u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5m8u:ic,5m76:hi,5u0u:ic","6/Lord_Howe"],[780,"9/Apia,9/Enderbury,9/Fakaofo,9/Tongatapu"],["mx;2zbc:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5m80:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5eg0:mx,5u00:l9,5m80:mx","9/Chatham"],["-8c;2zx0:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6p2c:-a0,4jdo:-8c,6p2c:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6hac:-a0,4r5o:-8c,6p2c:-a0,4jdo:-8c","9/Easter"],[-540,"9/Gambier"],[-600,"9/Honolulu,9/Rarotonga,9/Tahiti"],[840,"9/Kiritimati"],[-570,"9/Marquesas"],[-660,"9/Midway,9/Niue,9/Pago_Pago"],["k0;2zd0:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5u00:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5m80:k0,5m80:ic,5u00:k0","9/Norfolk"],[-480,"9/Pitcairn"]];
let _tzRuleMap = null;
let _supportedTzSet = null;

function parseFixedOffsetTz(tz) {
  if (tz === "UTC" || tz === "GMT" || tz === "Etc/UTC" || tz === "Etc/GMT" || tz === "Etc/GMT0" || tz === "Etc/GMT+0" || tz === "Etc/GMT-0") return 0;
  if (tz.startsWith("Etc/GMT")) {
    const m = /^Etc\/GMT([+-])(\d{1,2})$/.exec(tz);
    if (m) {
      const n = Number(m[2]);
      if (m[1] === "+" && n >= 1 && n <= 12) return -n * 60;
      if (m[1] === "-" && n >= 1 && n <= 14) return n * 60;
    }
  }
  return null;
}

function getTzRuleMap() {
  if (_tzRuleMap) return _tzRuleMap;
  const map = new Map();
  for (let i = 0; i < TZ_RULE_TABLE.length; i++) {
    const [rule, zonesCsv] = TZ_RULE_TABLE[i];
    const parts = zonesCsv.split(",");
    for (let j = 0; j < parts.length; j++) {
      const item = parts[j];
      const name = item.length > 2 && item[1] === "/" && item[0] >= "0" && item[0] <= "9"
        ? TZ_PREFIXES[Number(item[0])] + item.slice(2)
        : item;
      map.set(name, rule);
    }
  }
  _tzRuleMap = map;
  return map;
}

function decodeTzRule(raw) {
  const semi = raw.indexOf(";");
  const out = [Number.parseInt(raw.slice(0, semi), 36)];
  const segs = raw.slice(semi + 1).split(",");
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const colon = segs[i].indexOf(":");
    acc += Number.parseInt(segs[i].slice(0, colon), 36);
    out.push(acc, Number.parseInt(segs[i].slice(colon + 1), 36));
  }
  return out;
}

function getTzOffsetMinutes(utcMs, tz) {
  const fixed = parseFixedOffsetTz(tz);
  if (fixed !== null) return fixed;
  if (utcMs < TZ_WIN_START_MS || utcMs >= TZ_WIN_END_MS) return null;
  const map = getTzRuleMap();
  let rule = map.get(tz);
  if (rule === undefined) return null;
  if (typeof rule === "number") return rule;
  if (typeof rule === "string") {
    rule = decodeTzRule(rule);
    map.set(tz, rule);
  }
  const relMin = Math.floor((utcMs - TZ_WIN_START_MS) / 60000);
  let off = rule[0];
  for (let i = 1; i < rule.length; i += 2) {
    if (relMin >= rule[i]) off = rule[i + 1];
    else break;
  }
  return off;
}

export function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function toSafeDate(date) {
  if (isValidDateObj(date)) return date;
  if (date !== undefined && date !== null) {
    const parsed = new Date(date);
    if (isValidDateObj(parsed)) return parsed;
  }
  return new Date();
}

function normalizeTimeZone(timeZone) {
  return typeof timeZone === "string" ? timeZone.trim() : "";
}

const DATE_FMT_OPTS = { year: "numeric", month: "2-digit", day: "2-digit" };
const DATETIME_FMT_OPTS = { ...DATE_FMT_OPTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

function getLocalPartsFormatter(withTime) {
  if (withTime) {
    return (localDateTimePartsFmt ||= new Intl.DateTimeFormat("en-US", DATETIME_FMT_OPTS));
  }
  return (localDatePartsFmt ||= new Intl.DateTimeFormat("en-US", DATE_FMT_OPTS));
}

function getPartsFormatter(timeZone, withTime = false) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalPartsFormatter(withTime);
  const cache = withTime ? DATETIME_PARTS_CACHE : DATE_PARTS_CACHE;
  if (cache.has(tz)) return cache.get(tz);
  const baseOpts = withTime ? DATETIME_FMT_OPTS : DATE_FMT_OPTS;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", { ...baseOpts, timeZone: tz });
    cache.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalPartsFormatter(withTime);
    cache.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function isValidTimeZone(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return false;
  if (VALID_TZ_CACHE.has(tz)) return VALID_TZ_CACHE.get(tz);
  if (parseFixedOffsetTz(tz) !== null || getTzRuleMap().has(tz)) {
    VALID_TZ_CACHE.set(tz, true);
    return true;
  }
  if (!_supportedTzSet && typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
    try { _supportedTzSet = new Set(Intl.supportedValuesOf("timeZone")); } catch { _supportedTzSet = new Set(); }
  }
  if (_supportedTzSet && _supportedTzSet.has(tz)) {
    VALID_TZ_CACHE.set(tz, true);
    return true;
  }
  getPartsFormatter(tz, false);
  return Boolean(VALID_TZ_CACHE.get(tz));
}

function formatCivilDateKey(year, month, day) {
  const y = String(Math.trunc(Number(year) || 0)).padStart(4, "0");
  const m = String(Math.trunc(Number(month) || 0)).padStart(2, "0");
  const d = String(Math.trunc(Number(day) || 0)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildCivilDate(year, month, day) {
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth() + 1;
  const d = utc.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    dow: utc.getUTCDay(),
    key: formatCivilDateKey(y, m, d)
  };
}

function isCivilDateTuple(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    Number.isInteger(value.year) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.day)
  );
}

function extractNumericDateParts(parts) {
  const out = {};
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

function getCivilDate(date = new Date(), timeZone = "") {
  if (isCivilDateTuple(date)) {
    return buildCivilDate(date.year, date.month, date.day);
  }
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  const minuteKey = `${Math.floor(d.getTime() / 60000)}|${tz}`;
  const cached = CIVIL_DATE_MINUTE_CACHE.get(minuteKey);
  if (cached) return cached;
  let result = null;
  if (!tz) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  } else {
    const offMin = getTzOffsetMinutes(d.getTime(), tz);
    if (offMin !== null) {
      const shifted = new Date(d.getTime() + offMin * 60000);
      result = buildCivilDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
    } else try {
      const { year, month, day } = extractNumericDateParts(getPartsFormatter(tz, false).formatToParts(d));
      if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
        result = buildCivilDate(year, month, day);
      }
    } catch {
      // Fall through to browser-local Date accessors.
    }
  }
  if (!result) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (CIVIL_DATE_MINUTE_CACHE.size >= CIVIL_DATE_CACHE_MAX) {
    CIVIL_DATE_MINUTE_CACHE.clear();
  }
  CIVIL_DATE_MINUTE_CACHE.set(minuteKey, result);
  return result;
}

function getCivilDateKey(date = new Date(), timeZone = "") {
  return getCivilDate(date, timeZone).key;
}

function shiftCivilDate(civilOrDate, deltaDays = 0, timeZone = "") {
  const base = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const delta = Math.trunc(Number(deltaDays) || 0);
  return buildCivilDate(base.year, base.month, base.day + delta);
}

function civilDateToUtcNoon(civilOrYear, month, day) {
  if (isCivilDateTuple(civilOrYear)) {
    return new Date(Date.UTC(civilOrYear.year, civilOrYear.month - 1, civilOrYear.day, 12, 0, 0));
  }
  return new Date(Date.UTC(Number(civilOrYear), Number(month) - 1, Number(day), 12, 0, 0));
}

function resolveTzOffsetMinutes(ms, tz) {
  const fastOff = getTzOffsetMinutes(ms, tz);
  if (fastOff !== null) return fastOff;
  try {
    const { year: y, month: m, day: d, hour: h, minute: min } = extractNumericDateParts(
      getPartsFormatter(tz, true).formatToParts(new Date(ms))
    );
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && Number.isInteger(h) && Number.isInteger(min)) {
      const zonedAsUtcMs = Date.UTC(y, m - 1, d, h === 24 ? 0 : h, min, 0);
      return (zonedAsUtcMs - ms) / 60000;
    }
  } catch {}
  return null;
}

function civilDateToZonedHour(civilOrDate, hour, timeZone = "") {
  const civil = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const tz = normalizeTimeZone(timeZone);
  if (!tz) {
    return new Date(civil.year, civil.month - 1, civil.day, hour, 0, 0);
  }
  const guessMs = Date.UTC(civil.year, civil.month - 1, civil.day, hour, 0, 0);
  const offMin = resolveTzOffsetMinutes(guessMs, tz);
  if (offMin === null) return new Date(guessMs);
  const candMs = guessMs - offMin * 60000;
  const offMin2 = resolveTzOffsetMinutes(candMs, tz);
  if (offMin2 === null || offMin2 === offMin) return new Date(candMs);
  const refinedMs = guessMs - offMin2 * 60000;
  const offMin3 = resolveTzOffsetMinutes(refinedMs, tz);
  if (offMin3 !== null && offMin3 < offMin2) return new Date(candMs);
  return new Date(refinedMs);
}

function civilDateToZonedNoon(civilOrDate, timeZone = "") {
  return civilDateToZonedHour(civilOrDate, 12, timeZone);
}

function civilDateToZonedMidnight(civilOrDate, timeZone = "") {
  return civilDateToZonedHour(civilOrDate, 0, timeZone);
}

function getCivilMidnightBoundaries(date = new Date(), timeZone = "") {
  const ref = toSafeDate(date);
  const refMs = ref.getTime();
  const tz = normalizeTimeZone(timeZone);
  const civil = getCivilDate(ref, tz);
  const currentMidnight = civilDateToZonedMidnight(civil, tz);
  const nextCivil = shiftCivilDate(civil, 1, tz);
  let nextMidnight = civilDateToZonedMidnight(nextCivil, tz);
  if (!isValidDateObj(nextMidnight) || nextMidnight.getTime() <= refMs) {
    nextMidnight = civilDateToZonedMidnight(shiftCivilDate(civil, 2, tz), tz);
  }
  return { currentMidnight, nextMidnight };
}

function shiftCalendarDate(date = new Date(), deltaDays = 0, timeZone = "") {
  const shifted = shiftCivilDate(date, deltaDays, timeZone);
  return civilDateToZonedNoon(shifted, timeZone);
}

function getZonedClockParts(date = new Date(), timeZone = "") {
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  if (!tz) {
    return { hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds() };
  }
  const offMin = getTzOffsetMinutes(d.getTime(), tz);
  if (offMin !== null) {
    const shifted = new Date(d.getTime() + offMin * 60000);
    return { hour: shifted.getUTCHours(), minute: shifted.getUTCMinutes(), second: shifted.getUTCSeconds() };
  }
  return null;
}

const ARABIC_CLOCK_FMT_CACHE = new Map();
const ARABIC_CLOCK_FMT_CACHE_MAX = 64;

function getArabicClockFallbackFormatter(tz, withSeconds) {
  const key = `${withSeconds ? "1" : "0"}|${tz}`;
  let fmt = ARABIC_CLOCK_FMT_CACHE.get(key);
  if (fmt) return fmt;
  if (ARABIC_CLOCK_FMT_CACHE.size >= ARABIC_CLOCK_FMT_CACHE_MAX) {
    ARABIC_CLOCK_FMT_CACHE.clear();
  }
  const opts = { hour: "2-digit", minute: "2-digit", hour12: true };
  if (withSeconds) opts.second = "2-digit";
  try {
    fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", tz ? { ...opts, timeZone: tz } : opts);
  } catch {
    fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", opts);
  }
  ARABIC_CLOCK_FMT_CACHE.set(key, fmt);
  return fmt;
}

function formatArabicClockTime(date, timeZone = "", withSeconds = false) {
  if (!isValidDateObj(date)) return withSeconds ? "--:--:--" : "--:--";
  const tz = normalizeTimeZone(timeZone);
  const p = getZonedClockParts(date, tz);
  if (p) {
    const h12 = (p.hour % 12) || 12;
    const hh = h12 < 10 ? `0${h12}` : String(h12);
    const mm = p.minute < 10 ? `0${p.minute}` : String(p.minute);
    const ss = withSeconds ? `:${p.second < 10 ? `0${p.second}` : String(p.second)}` : "";
    return `${hh}:${mm}${ss} ${p.hour < 12 ? "ص" : "م"}`;
  }
  return getArabicClockFallbackFormatter(tz, Boolean(withSeconds)).format(date);
}

const TzDate = {
  isValidDateObj,
  toSafeDate,
  normalizeTimeZone,
  isValidTimeZone,
  formatCivilDateKey,
  getCivilDate,
  getCivilDateKey,
  shiftCivilDate,
  civilDateToUtcNoon,
  civilDateToZonedNoon,
  civilDateToZonedMidnight,
  getCivilMidnightBoundaries,
  shiftCalendarDate,
  getZonedClockParts,
  formatArabicClockTime
};

export const CALC_SETTINGS_VERSION = 1;
export const CALC_ANGLE_MIN = 0;
export const CALC_ANGLE_MAX = 30;
const CALC_METHOD_IDS = Object.freeze([
  "Jafari",
  "Tehran",
  "MuslimWorldLeague",
  "Egyptian",
  "Karachi",
  "UmmAlQura",
  "Dubai",
  "MoonsightingCommittee",
  "NorthAmerica",
  "Kuwait",
  "Qatar",
  "Singapore",
  "Turkey",
  "Other"
]);
export const HIGH_LATITUDE_RULE_IDS = Object.freeze([
  "recommended",
  "MiddleOfTheNight",
  "SeventhOfTheNight",
  "TwilightAngle"
]);
export const ASR_MADHAB_IDS = Object.freeze(["Shafi", "Hanafi"]);

const VALID_CALC_METHOD_IDS = new Set(CALC_METHOD_IDS);
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULE_IDS);
const VALID_ASR_MADHABS = new Set(ASR_MADHAB_IDS);

export const DEFAULT_CALC_SETTINGS = Object.freeze({
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 })
});

export function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

export function parseCalcNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const cleaned = normalizeUiDigits(raw)
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[٫،,]/g, ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

export function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return rounded === 0 ? 0 : rounded;
}

export function normalizeCalcSettings(raw) {
  const def = cloneDefaultCalcSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

  const method = typeof raw.method === "string" && VALID_CALC_METHOD_IDS.has(raw.method)
    ? raw.method
    : def.method;
  const highLatitudeRule = typeof raw.highLatitudeRule === "string" && VALID_HIGH_LAT_RULES.has(raw.highLatitudeRule)
    ? raw.highLatitudeRule
    : def.highLatitudeRule;
  const madhab = typeof raw.madhab === "string" && VALID_ASR_MADHABS.has(raw.madhab)
    ? raw.madhab
    : def.madhab;

  const rawAngles = raw.customAngles && typeof raw.customAngles === "object" ? raw.customAngles : {};
  const customAngles = {
    fajr: clampAngle(rawAngles.fajr, def.customAngles.fajr),
    maghrib: clampAngle(rawAngles.maghrib, def.customAngles.maghrib),
    isha: clampAngle(rawAngles.isha, def.customAngles.isha)
  };

  const rawAdj = raw.adjustments && typeof raw.adjustments === "object" ? raw.adjustments : {};
  const adjustments = {
    fajr: clampOffset(rawAdj.fajr),
    sunrise: clampOffset(rawAdj.sunrise),
    dhuhr: clampOffset(rawAdj.dhuhr),
    asr: clampOffset(rawAdj.asr),
    maghrib: clampOffset(rawAdj.maghrib),
    isha: clampOffset(rawAdj.isha),
    nightPrayer: clampOffset(rawAdj.nightPrayer)
  };

  return {
    version: CALC_SETTINGS_VERSION,
    method,
    customAngles,
    highLatitudeRule,
    madhab,
    adjustments
  };
}

export function serializeNormalizedCalcSettingsKey(s) {
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha},${a.nightPrayer}`;
}

export function serializeCalcSettingsKey(settings) {
  return serializeNormalizedCalcSettingsKey(normalizeCalcSettings(settings));
}

export function pickValidSunset(baseOrPt) {
  const pt = baseOrPt && baseOrPt.pt ? baseOrPt.pt : baseOrPt;
  if (!pt || typeof pt !== "object") return null;
  if (isValidDateObj(pt.sunset)) return pt.sunset;
  if (isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const boundary = pickValidSunset(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const prevBoundary = pickValidSunset(prevPt);
  const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
  const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
  const hasFajr = Boolean(pt && isValidDateObj(pt.fajr));
  const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
  const civilDate = getCivilDate(ref, timeZone);
  const shiftedCivilDate = shiftCivilDate(civilDate, rollover);
  const shiftedGreg = civilDateToUtcNoon(shiftedCivilDate);
  const islamicDow = shiftedCivilDate.dow;

  let nightStart = null;
  let nightEnd = null;
  if (isPreFajr) {
    nightStart = prevBoundary || (boundary ? new Date(boundary.getTime() - DAY_MS) : null);
    nightEnd = hasFajr ? pt.fajr : null;
  } else if (isBeforePrevSunset) {
    nightStart = prevBoundary;
    nightEnd = hasFajr ? pt.fajr : null;
  } else {
    nightStart = boundary;
    nightEnd = (nextPt && isValidDateObj(nextPt.fajr))
      ? nextPt.fajr
      : (hasFajr ? new Date(pt.fajr.getTime() + DAY_MS) : null);
  }

  const solarPhase = (isPreFajr || (sunsetRolled && (!nightEnd || ref < nightEnd))) ? "night" : "day";

  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset: sunsetRolled,
    isPreFajr,
    rollover,
    shiftedGreg,
    civilDate,
    shiftedCivilDate
  };
}

export { TzDate };
export default TzDate;

const isValidHijriYM = (y, m) => Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12;
const isValidHijriObj = o => Boolean(o && typeof o === "object" && isValidHijriYM(o.year, o.month) && Number.isInteger(o.day) && o.day >= 1 && o.day <= 30);

function parseIntlDigits(raw) {
  const ascii = normalizeUiDigits(raw ?? "").replace(/[^\d]/g, "");
  return ascii ? Number.parseInt(ascii, 10) : NaN;
}

function createIntlUmmAlQuraEngine() {
  const UAQ_Y0 = 1440, UAQ_D0 = 17785, UAQ_MASKS = [0x2ba,0x5b5,0x5aa,0xd55,0xa9a,0x92e,0x26e,0x55d,0xada,0x6d4,0x6a5,0xb27,0xa4d,0x4ad,0x56d,0xb5a,0x754,0xf49,0xe92,0xd26,0xa56];
  const UAQ_Y1 = UAQ_Y0 + UAQ_MASKS.length - 1, UAQ_YS = new Int32Array(UAQ_MASKS.length + 1);
  let _d = UAQ_D0;
  for (let i = 0; i < UAQ_MASKS.length; i++) {
    UAQ_YS[i] = _d;
    for (let m = 0; m < 12; m++) _d += (UAQ_MASKS[i] & (1 << m)) ? 30 : 29;
  }
  const UAQ_D1 = (UAQ_YS[UAQ_MASKS.length] = _d);
  const MEAN_LUNAR_MONTH = 29.530588853, REF_YEAR = 1448, REF_UTC_DAY = Math.floor(Date.UTC(2026, 5, 16) / DAY_MS);
  const monthStartCache = new Map(), monthLenCache = new Map(), utcDayCache = new Map();
  let initialized = false, formatter = null, supportedFlag = false;
  function formatUtcDayRaw(utcDay) {
    if (!formatter) return null;
    try {
      const parts = formatter.formatToParts(new Date(utcDay * DAY_MS + 43200000));
      let year = NaN, month = NaN, day = NaN;
      for (const p of parts) {
        if (p.type === "year") year = parseIntlDigits(p.value);
        else if (p.type === "month") month = parseIntlDigits(p.value);
        else if (p.type === "day") day = parseIntlDigits(p.value);
      }
      const res = { year, month, day };
      return isValidHijriObj(res) && year >= 1300 && year <= 1600 ? res : null;
    } catch { return null; }
  }
  function ensureInitialized() {
    if (initialized) return;
    initialized = true;
    try {
      if (typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function") {
        const c = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
        if (c.resolvedOptions?.().calendar === "islamic-umalqura" && typeof c.formatToParts === "function") formatter = c;
      }
    } catch { formatter = null; }
    const probeUtcDay = Math.floor(Date.UTC(2026, 11, 10) / DAY_MS);
    const probe = formatUtcDayRaw(probeUtcDay);
    if (probe) utcDayCache.set(probeUtcDay, probe);
    supportedFlag = Boolean(probe);
  }
  function formatUtcDay(utcDay) {
    ensureInitialized();
    if (!supportedFlag) return null;
    if (utcDayCache.has(utcDay)) return utcDayCache.get(utcDay);
    const res = formatUtcDayRaw(utcDay);
    if (utcDayCache.size >= 256) utcDayCache.clear();
    utcDayCache.set(utcDay, res);
    return res;
  }
  function fromGregorian(gy, gm, gd) {
    const utcDay = Math.floor(Date.UTC(gy, gm - 1, gd) / DAY_MS);
    if (utcDay >= UAQ_D0 && utcDay < UAQ_D1) {
      let lo = 0, hi = UAQ_MASKS.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (UAQ_YS[mid] <= utcDay) lo = mid; else hi = mid - 1; }
      const mask = UAQ_MASKS[lo];
      let rem = utcDay - UAQ_YS[lo];
      for (let m = 1; m <= 12; m++) {
        const len = (mask & (1 << (m - 1))) ? 30 : 29;
        if (rem < len) return { year: UAQ_Y0 + lo, month: m, day: rem + 1 };
        rem -= len;
      }
    }
    ensureInitialized();
    return supportedFlag ? formatUtcDay(utcDay) : null;
  }
  function getMonthStartUtcDay(y, m) {
    if (!isValidHijriYM(y, m)) return null;
    if (y >= UAQ_Y0 && y <= UAQ_Y1) {
      const i = y - UAQ_Y0, mask = UAQ_MASKS[i];
      let d = UAQ_YS[i];
      for (let k = 0; k < m - 1; k++) d += (mask & (1 << k)) ? 30 : 29;
      return d;
    }
    ensureInitialized();
    if (!supportedFlag) return null;
    const key = `${y}-${m}`;
    if (monthStartCache.has(key)) return monthStartCache.get(key);
    let cur = Math.round(REF_UTC_DAY + ((y - REF_YEAR) * 12 + (m - 1)) * MEAN_LUNAR_MONTH);
    for (let step = 0; step < 40; step++) {
      const h = formatUtcDay(cur);
      if (!h) { monthStartCache.set(key, null); return null; }
      if (h.year === y && h.month === m) { if (h.day === 1) { monthStartCache.set(key, cur); return cur; } cur -= (h.day - 1); continue; }
      let jump = Math.round((y - h.year) * 354.367 + (m - h.month) * MEAN_LUNAR_MONTH + (1 - h.day));
      cur += jump || ((h.year < y || (h.year === y && h.month < m)) ? 1 : -1);
    }
    monthStartCache.set(key, null);
    return null;
  }
  function getMonthLength(y, m) {
    if (!isValidHijriYM(y, m)) return null;
    if (y >= UAQ_Y0 && y <= UAQ_Y1) return (UAQ_MASKS[y - UAQ_Y0] & (1 << (m - 1))) ? 30 : 29;
    ensureInitialized();
    if (!supportedFlag) return null;
    const key = `${y}-${m}`;
    if (monthLenCache.has(key)) return monthLenCache.get(key);
    const startUtcDay = getMonthStartUtcDay(y, m), day30 = startUtcDay !== null ? formatUtcDay(startUtcDay + 29) : null;
    if (!day30) return null;
    const len = (day30.year === y && day30.month === m && day30.day === 30) ? 30 : 29;
    monthLenCache.set(key, len);
    const nextKey = `${m === 12 ? y + 1 : y}-${m === 12 ? 1 : m + 1}`;
    if (!monthStartCache.has(nextKey)) monthStartCache.set(nextKey, startUtcDay + len);
    return len;
  }
  return {
    get supported() { return true; },
    get engine() { return "islamic-umalqura"; },
    fromGregorian, getMonthStartUtcDay, getMonthLength
  };
}

const HIJRI_INTL = createIntlUmmAlQuraEngine();
Object.defineProperty(HIJRI_CONFIG, "calendarEngine", {
  get() { return HIJRI_INTL.engine; },
  enumerable: true,
  configurable: true
});

function tabularHijriMonthLen(y, m) {
  const override = HIJRI_CONFIG.monthLengths?.[`${y}-${m}`];
  if (override) return override;
  if (m === 12 && ((((11 * y + 14) % 30) + 30) % 30) < 11) return 30;
  return m % 2 === 1 ? 30 : 29;
}

function monthLen(y, m) {
  const intlLen = HIJRI_INTL.getMonthLength(y, m);
  return (intlLen === 29 || intlLen === 30) ? intlLen : tabularHijriMonthLen(y, m);
}

const HIJRI_SIGNED_INT_RE = /^[+-]?\d+$/;
const HIJRI_CIVIL_CACHE_MAX = 512;
const hijriCivilDateCache = new Map();

function normalizeHijriOffset(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= HIJRI_OFFSET_MIN && val <= HIJRI_OFFSET_MAX ? val : 0;
  }
  const str = String(val ?? "").trim();
  if (!HIJRI_SIGNED_INT_RE.test(str)) return 0;
  const parsed = Number.parseInt(str, 10);
  if (!Number.isInteger(parsed) || parsed < HIJRI_OFFSET_MIN || parsed > HIJRI_OFFSET_MAX) return 0;
  return parsed;
}

function addHijriDays(h, delta) {
  let { year, month, day } = h, len;
  day += delta;
  while (day > (len = monthLen(year, month))) { day -= len; if (++month > 12) { month = 1; year++; } }
  while (day < 1) { if (--month < 1) { month = 12; year--; } day += monthLen(year, month); }
  return { year, month, day };
}

const ISO_DATE_KEY_PARTS_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function applyHijriMonthsTable(payload) {
  if (!isPlainRecord(payload)) return { applied: false, count: 0, changed: false, version: HIJRI_CONFIG.tableVersion || 0 };
  let count = 0, changed = false;
  const assignLen = (y, m, len) => {
    if ((len !== 29 && len !== 30) || !isValidHijriYM(y, m)) return;
    const key = `${y}-${m}`;
    if (HIJRI_CONFIG.monthLengths[key] !== len) changed = true;
    HIJRI_CONFIG.monthLengths[key] = len; count++;
  };
  if (isPlainRecord(payload.years)) {
    for (const [yk, arr] of Object.entries(payload.years)) {
      if (!/^\d{3,4}$/.test(yk) || !Array.isArray(arr) || arr.length !== 12 || !arr.every(v => v === 29 || v === 30)) continue;
      const y = Number.parseInt(yk, 10);
      for (let i = 0; i < 12; i++) assignLen(y, i + 1, arr[i]);
    }
  }
  if (isPlainRecord(payload.monthLengths)) {
    for (const [k, len] of Object.entries(payload.monthLengths)) {
      const m = /^(\d{3,4})-(1[0-2]|[1-9])$/.exec(k);
      if (m) assignLen(Number.parseInt(m[1], 10), Number.parseInt(m[2], 10), len);
    }
  }
  if (typeof payload.anchorGregorian === "string" && ISO_DATE_KEY_PARTS_RE.test(payload.anchorGregorian)) {
    if (HIJRI_CONFIG.anchorGregorian !== payload.anchorGregorian) changed = true;
    HIJRI_CONFIG.anchorGregorian = payload.anchorGregorian;
  }
  if (isValidHijriObj(payload.anchorHijri)) {
    const { year, month, day } = payload.anchorHijri, a = HIJRI_CONFIG.anchorHijri;
    if (a.year !== year || a.month !== month || a.day !== day) changed = true;
    HIJRI_CONFIG.anchorHijri = { year, month, day };
  }
  if (count > 0) {
    HIJRI_CONFIG.tableVersion = Number.isInteger(payload.version) && payload.version > 0 ? payload.version : 1;
    HIJRI_CONFIG.tableSource = "external";
  }
  if (changed) hijriCivilDateCache.clear();
  return { applied: count > 0, count, changed, version: HIJRI_CONFIG.tableVersion || 0 };
}

function utcDayToLocalDate(utcDay) {
  const d = new Date(utcDay * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function compareHijriDates(a, b) {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month !== b.month) return a.month - b.month;
  return a.day - b.day;
}

function diffHijriDays(from, to) {
  const cmp = compareHijriDates(from, to);
  if (cmp === 0) return 0;
  const sign = cmp < 0 ? 1 : -1, start = cmp < 0 ? from : to, end = cmp < 0 ? to : from;
  if (start.year === end.year && start.month === end.month) return sign * (end.day - start.day);
  let days = monthLen(start.year, start.month) - start.day, y = start.year, m = start.month + 1;
  if (m > 12) { m = 1; y++; }
  while (y < end.year || (y === end.year && m < end.month)) { days += monthLen(y, m); if (++m > 12) { m = 1; y++; } }
  return sign * (days + end.day);
}

function getHijriDateKey(h) {
  return h && h.year && h.month && h.day ? TzDate.formatCivilDateKey(h.year, h.month, h.day) : "";
}

function parseIsoDateKeyParts(dateKey) {
  const m = ISO_DATE_KEY_PARTS_RE.exec(String(dateKey || ""));
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
}

function parseHijriDateKey(dateKey) {
  const p = parseIsoDateKeyParts(dateKey);
  return p && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= 30 ? p : null;
}

function isLegacyGregorianDateKey(dateKey) {
  const p = parseIsoDateKeyParts(dateKey);
  return Boolean(p && p.year >= 1900 && p.month >= 1 && p.month <= 12 && p.day >= 1 && p.day <= 31);
}

function isValidHijriDateKey(dateKey) {
  const h = parseHijriDateKey(dateKey);
  return Boolean(h && h.year >= 1300 && h.year < 1900 && h.day >= 1 && h.day <= monthLen(h.year, h.month));
}

function addHijriDateKeyDays(hijriOrKey, delta) {
  const h = typeof hijriOrKey === "string" ? parseHijriDateKey(hijriOrKey) : hijriOrKey;
  return h ? getHijriDateKey(addHijriDays(h, delta)) : "";
}

function gregorianToAnchorHijri(gy, gm, gd) {
  const a = parseIsoDateKeyParts(HIJRI_CONFIG.anchorGregorian);
  if (!a || !HIJRI_CONFIG.anchorHijri) return null;
  return addHijriDays(HIJRI_CONFIG.anchorHijri, Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS));
}

function resolveHijriCivilDate(gy, gm, gd) {
  if (!Number.isInteger(gy) || !Number.isInteger(gm) || !Number.isInteger(gd)) return null;
  const cacheKey = `${gy}-${gm < 10 ? "0" : ""}${gm}-${gd < 10 ? "0" : ""}${gd}`;
  if (hijriCivilDateCache.has(cacheKey)) {
    const hit = hijriCivilDateCache.get(cacheKey);
    return hit ? { year: hit.year, month: hit.month, day: hit.day } : null;
  }
  const res = HIJRI_INTL.fromGregorian(gy, gm, gd) || gregorianToAnchorHijri(gy, gm, gd);
  if (hijriCivilDateCache.size >= HIJRI_CIVIL_CACHE_MAX) {
    hijriCivilDateCache.clear();
  }
  hijriCivilDateCache.set(cacheKey, res ? { year: res.year, month: res.month, day: res.day } : null);
  return res ? { year: res.year, month: res.month, day: res.day } : null;
}

function resolveShiftedHijriCivilDate(gy, gm, gd, hijriOffset = 0) {
  const base = resolveHijriCivilDate(gy, gm, gd);
  if (!base) return null;
  const offset = normalizeHijriOffset(hijriOffset);
  return offset ? addHijriDays(base, offset) : base;
}

function gregorianKeyToHijriKey(gregKey, offset = 0) {
  const p = parseIsoDateKeyParts(gregKey);
  if (!p || p.year < 1900 || p.month < 1 || p.month > 12 || p.day < 1 || p.day > 31) return "";
  const base = resolveHijriCivilDate(p.year, p.month, p.day);
  if (!base) return "";
  const eff = Number.isInteger(offset) ? offset : 0;
  return getHijriDateKey(eff ? addHijriDays(base, eff) : base);
}

function computeImsakStart(dayPt) {
  if (!dayPt || !isValidDateObj(dayPt.fajr)) return null;
  return new Date(dayPt.fajr.getTime() - 10 * 60000);
}

function computeShuruqStart(dayPt) {
  if (!dayPt || !isValidDateObj(dayPt.sunrise)) return null;
  const raw = new Date(dayPt.sunrise.getTime() + 15 * 60000);
  if (isValidDateObj(dayPt.dhuhr)) {
    return new Date(Math.min(raw.getTime(), dayPt.dhuhr.getTime()));
  }
  return raw;
}

function spanOffsetDate(startMs, endMs, spanMs, minSpanMins, offsetMins, ratio) {
  return spanMs > minSpanMins * 60000
    ? new Date(startMs + offsetMins * 60000)
    : new Date(Math.min(endMs, startMs + Math.floor(spanMs * ratio)));
}

const CARRIED_EVENING_COMPLETION_STATION_IDS = new Set(["maghrib", "nafila_maghrib", "ghufayla", "isha", "watira"]);
const CARRIED_EVENING_OBLIGATORY_IDS = Object.freeze(
  OBLIGATORY_PRAYER_IDS.filter(id => CARRIED_EVENING_COMPLETION_STATION_IDS.has(id))
);

function resolveCombinedPrayerStarts({
  dayPt = null,
  eveningPt = dayPt,
  showAsrFadila = false,
  showIshaOpt = false
} = {}) {
  const evPt = eveningPt || dayPt;
  const rawAsr = dayPt ? (showAsrFadila ? dayPt.asr : dayPt.dhuhr) : null;
  const rawIsha = evPt ? (showIshaOpt ? evPt.isha : evPt.maghrib) : null;
  return {
    asrStart: isValidDateObj(rawAsr) ? rawAsr : null,
    ishaStart: isValidDateObj(rawIsha) ? rawIsha : null
  };
}

function buildCivilDayScheduleContext({
  dayPt = null,
  ongoingNight = null,
  now = null,
  isPreFajr = false,
  isOngoingEveningBeforeLegalMidnight = null,
  showAsrFadila = false,
  showIshaOpt = false
} = {}) {
  if (!dayPt || typeof dayPt !== "object") {
    return {
      isOngoingEveningBeforeLegalMidnight: false,
      legalMidnight: null,
      activeCarriedObligatoryIds: [],
      civilObligatoryTimes: { subh: null, dhuhr: null, asr: null, maghrib: null, isha: null }
    };
  }
  const { asrStart, ishaStart } = resolveCombinedPrayerStarts({
    dayPt,
    eveningPt: dayPt,
    showAsrFadila,
    showIshaOpt
  });
  const candidateMidnight = ongoingNight?.middleOfTheNight;
  const hasMidnight = isValidDateObj(candidateMidnight);
  const ongoing = typeof isOngoingEveningBeforeLegalMidnight === "boolean"
    ? isOngoingEveningBeforeLegalMidnight
    : Boolean(isPreFajr && hasMidnight && isValidDateObj(now) && now < candidateMidnight);
  return {
    isOngoingEveningBeforeLegalMidnight: ongoing,
    legalMidnight: ongoing && hasMidnight ? candidateMidnight : null,
    activeCarriedObligatoryIds: ongoing ? CARRIED_EVENING_OBLIGATORY_IDS.slice() : [],
    civilObligatoryTimes: {
      subh: isValidDateObj(dayPt.fajr) ? dayPt.fajr : null,
      dhuhr: isValidDateObj(dayPt.dhuhr) ? dayPt.dhuhr : null,
      asr: asrStart || null,
      maghrib: isValidDateObj(dayPt.maghrib) ? dayPt.maghrib : null,
      isha: ishaStart || null
    }
  };
}

function computeNafilahStartTimes({
  dayPt = null,
  eveningPt = dayPt,
  eveningSunnah = null,
  showAsrFadila = false,
  showIshaOpt = false,
  ishaStart = null,
  endOfNight = null
} = {}) {
  let nafila_fajr = null;
  if (dayPt && isValidDateObj(dayPt.fajr) && isValidDateObj(dayPt.sunrise)) {
    const fajrMs = dayPt.fajr.getTime();
    const sunriseMs = dayPt.sunrise.getTime();
    nafila_fajr = spanOffsetDate(fajrMs, sunriseMs, Math.max(0, sunriseMs - fajrMs), 2, 2, 0.1);
  }
  const nafila_dhuhr = dayPt && isValidDateObj(dayPt.dhuhr) ? dayPt.dhuhr : null;
  let nafila_asr = null;
  if (dayPt && isValidDateObj(dayPt.dhuhr)) {
    if (showAsrFadila && isValidDateObj(dayPt.asr)) {
      nafila_asr = new Date(Math.max(dayPt.dhuhr.getTime(), dayPt.asr.getTime() - 20 * 60000));
    } else if (isValidDateObj(dayPt.sunset)) {
      nafila_asr = new Date(Math.min(dayPt.dhuhr.getTime() + 15 * 60000, dayPt.sunset.getTime()));
    }
  }
  const evPt = eveningPt || dayPt;
  let nafila_maghrib = null;
  let ghufayla = null;
  if (evPt && isValidDateObj(evPt.maghrib) && isValidDateObj(evPt.isha)) {
    const maghribMs = evPt.maghrib.getTime();
    const ishaMs = evPt.isha.getTime();
    const maghribToIshaMs = Math.max(0, ishaMs - maghribMs);
    nafila_maghrib = spanOffsetDate(maghribMs, ishaMs, maghribToIshaMs, 20, 12, 0.4);
    ghufayla = spanOffsetDate(maghribMs, ishaMs, maghribToIshaMs, 20, 20, 0.6);
  }
  const resolvedIshaStart = isValidDateObj(ishaStart)
    ? ishaStart
    : resolveCombinedPrayerStarts({ dayPt, eveningPt: evPt, showAsrFadila, showIshaOpt }).ishaStart;
  const resolvedEndOfNight = isValidDateObj(endOfNight)
    ? endOfNight
    : (eveningSunnah?.middleOfTheNight || null);
  let watira = null;
  if (isValidDateObj(resolvedIshaStart) && isValidDateObj(resolvedEndOfNight)) {
    const ishaStartMs = resolvedIshaStart.getTime();
    const endOfNightMs = resolvedEndOfNight.getTime();
    watira = spanOffsetDate(ishaStartMs, endOfNightMs, Math.max(0, endOfNightMs - ishaStartMs), 14, 14, 0.35);
  }
  return { nafila_fajr, nafila_dhuhr, nafila_asr, nafila_maghrib, ghufayla, watira };
}

// BEGIN STANDALONE_TIMED_DEED_RULES (auto-generated by .github/validators/build-catalog.mjs)
const STANDALONE_TIMED_DEED_RULES = Object.freeze([{"prefKey":"extraStations","ew":{"recurrence":"weekly","weekdays":[5],"phase":"day","start_anchor":"sunrise","end_anchor":"dhuhr","start_offset_mins":15,"dates":[{"hijri_month":10,"hijri_day":1},{"hijri_month":12,"hijri_days":[10,18]}]}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":1}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":2}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":3}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":4}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":5}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":6}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":7}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":8}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":9}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":10}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":11}},{"prefKey":"extraStations","ew":{"recurrence":"daily","start_anchor":"day_hour","end_anchor":"day_hour","day_hour":12}},{"prefKey":"nawafil","ew":{"recurrence":"daily","prayer_triggers":["maghrib"],"trigger_position":"after","start_anchor":"maghrib","end_anchor":"isha","start_offset_mins":0}}].map(r => Object.freeze({ prefKey: r.prefKey, ew: Object.freeze(r.ew) })));
// END STANDALONE_TIMED_DEED_RULES

function isTimedDeedPrefEnabled(prefKey, prefs) {
  if (!prefs || prefs.enabled === false) return false;
  if (prefKey === "nawafil") return prefs.nawafil === true;
  if (prefKey === "nightPrayer") return prefs.nightPrayer === true;
  return prefs.extraStations !== false;
}

function collectPassiveAlertTimestamps({
  pt = null,
  sunnah = null,
  ongoingNight = null,
  nextFajr = null,
  prefs = null,
  showAsrFadila = false,
  showIshaOpt = false,
  includeOccasions = true,
  occasionsOnly = false,
  dayHijri = null,
  nextNightHijri = null,
  civilDow = null,
  nightDow = null,
  dayMonthLen = null,
  nightMonthLen = null
} = {}) {
  const out = [];
  const pushDate = (dt, includePre = true, allowCatchup = true) => {
    if (isValidDateObj(dt)) out.push({ ts: dt.getTime(), includePre, allowCatchup });
  };
  if (!occasionsOnly) {
    if (pt && typeof pt === "object") {
      const { asrStart, ishaStart } = resolveCombinedPrayerStarts({
        dayPt: pt,
        eveningPt: pt,
        showAsrFadila: Boolean(showAsrFadila),
        showIshaOpt: Boolean(showIshaOpt)
      });
      const prayerStarts = {
        fajr: pt.fajr,
        dhuhr: pt.dhuhr,
        asr: asrStart,
        maghrib: pt.maghrib,
        isha: ishaStart
      };
      for (const prayerKey of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) {
        if (isAlertPrefEnabled(prayerKey, prefs)) pushDate(prayerStarts[prayerKey], true, true);
      }
      if (isAlertPrefEnabled("iftar", prefs)) pushDate(pt.maghrib, true, true);
      if (isAlertPrefEnabled("imsak", prefs)) pushDate(computeImsakStart(pt), true, true);
      if (isAlertPrefEnabled("shuruq", prefs)) pushDate(computeShuruqStart(pt), true, true);
      if (isAlertPrefEnabled("nawafil", prefs)) {
        const nawafil = computeNafilahStartTimes({
          dayPt: pt,
          eveningPt: pt,
          eveningSunnah: sunnah,
          showAsrFadila: Boolean(showAsrFadila),
          showIshaOpt: Boolean(showIshaOpt),
          ishaStart
        });
        for (const id of NAWAFIL_ALERT_STATION_IDS) pushDate(nawafil[id], false, true);
      }
      if (
        prefs &&
        prefs.enabled !== false &&
        (isAlertPrefEnabled("extraStations", prefs) || isAlertPrefEnabled("nawafil", prefs) || isAlertPrefEnabled("nightPrayer", prefs))
      ) {
        const resolvedNightDow = Number.isInteger(nightDow) ? nightDow : (Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null);
        const [resolvedDayMLen, resolvedNightMLen] = resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen);
        const pushTimedMs = ts => {
          if (Number.isFinite(ts)) out.push({ ts, includePre: false, allowCatchup: false });
        };
        for (let i = 0; i < STANDALONE_TIMED_DEED_RULES.length; i++) {
          const rule = STANDALONE_TIMED_DEED_RULES[i];
          if (!rule || !rule.ew || !isTimedDeedPrefEnabled(rule.prefKey, prefs)) continue;
          const ew = rule.ew;
          const mask = resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen);
          if (mask === 0) continue;
          visitExecutionWindowFireTimesMs(
            ew,
            pt,
            sunnah,
            {
              matchDay: (mask & 1) !== 0,
              matchNight: (mask & 2) !== 0,
              civilDow,
              nightDow: resolvedNightDow,
              dayHijri,
              nextNightHijri
            },
            pushTimedMs
          );
        }
      }
    }
    if (isAlertPrefEnabled("nightPrayer", prefs)) {
      pushDate(sunnah?.nightPrayer, true, true);
      pushDate(ongoingNight?.nightPrayer, true, true);
    }
    if (isValidDateObj(nextFajr)) {
      if (isAlertPrefEnabled("fajr", prefs)) pushDate(nextFajr, true, true);
      if (isAlertPrefEnabled("imsak", prefs)) pushDate(computeImsakStart({ fajr: nextFajr }), true, true);
    }
  }
  if (includeOccasions && pt && typeof pt === "object" && prefs && isAlertPrefEnabled("hijriOccasions", prefs)) {
    const { dayMs, eveMs } = resolveHijriOccasionFireTimesMs(pt);
    if (Number.isFinite(dayMs)) out.push({ ts: dayMs, includePre: false, allowCatchup: true });
    if (Number.isFinite(eveMs)) out.push({ ts: eveMs, includePre: false, allowCatchup: true });
  }
  return out;
}

function isNocturnalWindowAnchor(startAnchor, endAnchor) {
  return startAnchor === "maghrib"
    || startAnchor === "isha"
    || startAnchor === "midnight"
    || startAnchor === "last_third"
    || (startAnchor === "sunset" && endAnchor === "next_fajr");
}

function resolveHijriOccasionFireTimesMs(pt) {
  if (!pt || typeof pt !== "object") return { dayMs: null, eveMs: null };
  const dayMs = isValidDateObj(pt.sunrise)
    ? pt.sunrise.getTime() + 30 * 60000
    : (isValidDateObj(pt.fajr) ? pt.fajr.getTime() + 60 * 60000 : null);
  const eveMs = isValidDateObj(pt.maghrib) ? pt.maghrib.getTime() + 15 * 60000 : null;
  return { dayMs, eveMs };
}

function visitExecutionWindowFireTimesMs(
  ew,
  pt,
  sunnah,
  { matchDay = true, matchNight = true, civilDow = null, nightDow = null, dayHijri = null, nextNightHijri = null } = {},
  onTrigger
) {
  if (!ew || !pt || typeof onTrigger !== "function") return;

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    if (matchDay && isValidDateObj(pt.sunrise) && isValidDateObj(pt.sunset)) {
      const sunriseMs = pt.sunrise.getTime();
      const daySpanMs = Math.max(3600000, pt.sunset.getTime() - sunriseMs);
      const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
      const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
      onTrigger(sunriseMs + hrIdx * (daySpanMs / 12) + off * 60000, `dh${ew.day_hour}`, false);
    }
    return;
  }

  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const offMs = resolvePrayerTriggerStartOffset(ew) * 60000;
    for (let i = 0; i < ew.prayer_triggers.length; i++) {
      const trig = ew.prayer_triggers[i];
      const isNightTrig = isNightPrayerTrigger(trig);
      if (isNightTrig ? !matchNight : !matchDay) continue;
      const base = resolveBaseAnchorDate(trig, pt, sunnah);
      if (base) onTrigger(base.getTime() + offMs, trig, isNightTrig);
    }
    return;
  }

  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor) continue;
      if (w.phase === "night" && !matchNight) continue;
      if (w.phase === "day" && !matchDay) continue;
      const isNightWin = w.phase === "night" || (w.phase !== "day" && isNocturnalWindowAnchor(w.start_anchor, w.end_anchor));
      if (Array.isArray(w.weekdays) && w.weekdays.length > 0) {
        const refDow = isNightWin ? nightDow : civilDow;
        if (Number.isInteger(refDow) && !w.weekdays.includes(refDow)) continue;
      }
      if (!matchesWindowHijriDay(w, isNightWin ? nextNightHijri : dayHijri)) continue;
      const base = resolveBaseAnchorDate(w.start_anchor, pt, sunnah);
      if (base) {
        const off = Number.isInteger(w.start_offset_mins) ? w.start_offset_mins : 0;
        onTrigger(base.getTime() + off * 60000, `${w.start_anchor}_${i}`, isNightWin);
      }
    }
    return;
  }

  const isEveAnchor = ew.is_eve === true || ew.phase === "night";
  const isNightDefault = isEveAnchor || isNocturnalWindowAnchor(ew.start_anchor, ew.end_anchor);
  if (isNightDefault ? !matchNight : !matchDay) return;
  const anchor = (isEveAnchor && ew.start_anchor !== "last_third" && ew.start_anchor !== "maghrib" && ew.start_anchor !== "isha" && ew.start_anchor !== "midnight")
    ? "sunset"
    : ew.start_anchor;
  const base = resolveBaseAnchorDate(anchor, pt, sunnah);
  if (base) {
    const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    onTrigger(base.getTime() + off * 60000, anchor || "deed", isNightDefault);
  }
}

function resolveBaseAnchorDate(anchor, pt, sunnah) {
  if (!pt) return null;
  switch (anchor) {
    case "fajr": return isValidDateObj(pt.fajr) ? pt.fajr : null;
    case "sunrise": return isValidDateObj(pt.sunrise) ? pt.sunrise : null;
    case "dhuhr": return isValidDateObj(pt.dhuhr) ? pt.dhuhr : null;
    case "asr": return isValidDateObj(pt.asr) ? pt.asr : null;
    case "sunset": return isValidDateObj(pt.sunset) ? pt.sunset : null;
    case "maghrib": return isValidDateObj(pt.maghrib) ? pt.maghrib : null;
    case "isha": return isValidDateObj(pt.isha) ? pt.isha : null;
    case "midnight": return isValidDateObj(sunnah?.middleOfTheNight) ? sunnah.middleOfTheNight : null;
    case "last_third": return isValidDateObj(sunnah?.lastThirdOfTheNight) ? sunnah.lastThirdOfTheNight : null;
    default: return null;
  }
}

function resolvePrayerTriggerStartOffset(ew) {
  const pos = ew?.trigger_position || "after";
  if (Number.isInteger(ew?.start_offset_mins)) {
    return pos === "before" ? (ew.start_offset_mins <= 0 ? ew.start_offset_mins : -5) : ew.start_offset_mins;
  }
  if (pos === "before") return -5;
  if (pos === "during") return 0;
  return 10;
}

const SOLAR_RANGE_KEY_RE = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/;
const solarRangeCache = new WeakMap();

function hasSolarRangeBounds(obj) {
  return Boolean(
    obj &&
    typeof obj.start_month === "number" &&
    typeof obj.start_day === "number" &&
    typeof obj.end_month === "number" &&
    typeof obj.end_day === "number"
  );
}

function getSolarRangeEntries(solarRange) {
  if (!solarRange || typeof solarRange !== "object") return [];
  const cached = solarRangeCache.get(solarRange);
  if (cached) return cached;
  const out = [];
  if (Array.isArray(solarRange)) {
    for (let i = 0; i < solarRange.length; i++) {
      const r = solarRange[i];
      if (hasSolarRangeBounds(r)) {
        out.push({ startMonth: r.start_month, startDay: r.start_day, endMonth: r.end_month, endDay: r.end_day, bucket: r });
      }
    }
  } else {
    for (const [key, val] of Object.entries(solarRange)) {
      if (!val || typeof val !== "object") continue;
      if (hasSolarRangeBounds(val)) {
        out.push({ startMonth: val.start_month, startDay: val.start_day, endMonth: val.end_month, endDay: val.end_day, bucket: val });
      } else {
        const mRange = SOLAR_RANGE_KEY_RE.exec(key);
        if (mRange) {
          out.push({
            startMonth: Number(mRange[1]),
            startDay: Number(mRange[2]),
            endMonth: Number(mRange[3]),
            endDay: Number(mRange[4]),
            bucket: val
          });
        }
      }
    }
  }
  solarRangeCache.set(solarRange, out);
  return out;
}

function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
  if (
    !Number.isInteger(gMonth) || !Number.isInteger(gDay) ||
    typeof startMonth !== "number" || typeof startDay !== "number" ||
    typeof endMonth !== "number" || typeof endDay !== "number"
  ) {
    return false;
  }
  const cur = gMonth * 100 + gDay;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  return start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
}

function appendUniqueIds(target, seen, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

export function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  const occasionEveIds = [];
  const occasionDayIds = [];
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds, occasionEveIds, occasionDayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const occEveSeen = new Set();
  const occDaySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;

  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay, isOccasion = true) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) {
      appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
      if (isOccasion) appendUniqueIds(occasionEveIds, occEveSeen, bucketObj.eve_after_sunset);
    }
    if (intoDay) {
      appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
      if (isOccasion) appendUniqueIds(occasionDayIds, occDaySeen, bucketObj.daytime);
    }
  };

  if (hasHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], true, true, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], true, true, true);
    if (isLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], true, true, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], true, true, true);
    if (isLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, true, true);
  }

  if (buckets.weekday) {
    if (Number.isInteger(eveDow)) collect(buckets.weekday[String(eveDow)], true, false, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true, false);
  }

  if (hasHijri) {
    if (buckets.hijri_month_weekday) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday[`${m}-${eveDow}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true, true);
    }
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`], false, true, true);
    }
  }

  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], true, true, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], true, true, true);
    if (buckets.solar_range) {
      const ranges = getSolarRangeEntries(buckets.solar_range);
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (isInSolarRange(gMonth, gDay, r.startMonth, r.startDay, r.endMonth, r.endDay)) {
          collect(r.bucket, true, true, true);
        }
      }
    }
  }

  return { eveIds, dayIds, occasionEveIds, occasionDayIds };
}

function isNightPrayerTrigger(trigger) {
  return trigger === "maghrib" || trigger === "isha";
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function matchesHijriDateSpec(spec, h, mLen, dow) {
  if (!spec || !h) return false;
  if (Number.isInteger(spec.hijri_month) && h.month !== spec.hijri_month) return false;
  if (Array.isArray(spec.weekdays)) {
    if (!Number.isInteger(dow) || !spec.weekdays.includes(dow)) return false;
    if (Number.isInteger(spec.weekday_occurrence)) {
      return Math.floor((h.day - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return Number.isInteger(spec.hijri_month) && h.month === spec.hijri_month;
  if (spec.hijri_last_day === true) return Number.isInteger(mLen) && h.day === mLen;
  if (Number.isInteger(spec.hijri_day)) return h.day === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(h.day);
  if (spec.hijri_day_range && typeof spec.hijri_day_range === "object") {
    const start = Number(spec.hijri_day_range.start);
    const end = Number(spec.hijri_day_range.end);
    return Number.isFinite(start) && Number.isFinite(end) && h.day >= start && h.day <= end;
  }
  return false;
}

function matchesWindowHijriDay(w, h) {
  if (!w || typeof w !== "object") return false;
  const hasDays = Array.isArray(w.hijri_days) && w.hijri_days.length > 0;
  const hasRange = Boolean(w.hijri_day_range && typeof w.hijri_day_range === "object");
  if (!hasDays && !hasRange) return true;
  if (!h || !Number.isInteger(h.day)) return true;
  if (hasDays && w.hijri_days.includes(h.day)) return true;
  if (hasRange) {
    const start = Number(w.hijri_day_range.start);
    const end = Number(w.hijri_day_range.end);
    if (Number.isFinite(start) && Number.isFinite(end) && h.day >= start && h.day <= end) return true;
  }
  return false;
}

function matchesHijriDateList(list, h, mLen, dow) {
  if (!Array.isArray(list) || !list.length || !h) return false;
  for (let i = 0; i < list.length; i++) {
    if (matchesHijriDateSpec(list[i], h, mLen, dow)) return true;
  }
  return false;
}

function resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen) {
  return [
    Number.isInteger(dayMonthLen) ? dayMonthLen : (dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30),
    Number.isInteger(nightMonthLen) ? nightMonthLen : (nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30)
  ];
}

function resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen) {
  if (!ew || typeof ew !== "object") return 0;
  let mask = 0;
  const rec = ew.recurrence;
  if (rec === "daily") {
    return 3;
  }
  if (rec === "weekly") {
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    const hasWeekdays = Array.isArray(ew.weekdays) && ew.weekdays.length > 0;
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    if (ewPhase === "day" || ewPhase === "both") {
      if (
        (Number.isInteger(civilDow) && hasWeekdays && ew.weekdays.includes(civilDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, dayHijri, resolvedDayMLen, civilDow))
      ) {
        mask |= 1;
      }
    }
    if (ewPhase === "night" || ewPhase === "both" || ew.is_eve === true) {
      if (
        (Number.isInteger(resolvedNightDow) && hasWeekdays && ew.weekdays.includes(resolvedNightDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, nextNightHijri, resolvedNightMLen, resolvedNightDow))
      ) {
        mask |= 2;
      }
    }
    return mask;
  }
  if (rec === "monthly" || rec === "annual") {
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    const isEveOnly = ew.is_eve === true || ew.phase === "night" || (
      ew.include_eve !== true &&
      ew.phase !== "both" &&
      ew.phase !== "day" &&
      ew.is_eve !== false &&
      isNocturnalAnchor(ew.start_anchor)
    );
    const includeEve = !isEveOnly && (ew.include_eve === true || ew.phase === "both");
    const hasExplicitEveDates = Array.isArray(ew.eve_dates) && ew.eve_dates.length > 0;
    const matchesTarget = (h, mLen, dow) => (
      hasDates ? matchesHijriDateList(ew.dates, h, mLen, dow) : matchesHijriDateSpec(ew, h, mLen, dow)
    );
    if (!isEveOnly && matchesTarget(dayHijri, resolvedDayMLen, civilDow)) mask |= 1;
    if (hasExplicitEveDates) {
      if (matchesHijriDateList(ew.eve_dates, nextNightHijri, resolvedNightMLen, resolvedNightDow)) mask |= 2;
    } else if ((isEveOnly || includeEve) && matchesTarget(nextNightHijri, resolvedNightMLen, resolvedNightDow)) {
      mask |= 2;
    }
  }
  return mask;
}

function resolveTimedDeedPhaseMatch(ew, { dayHijri = null, nextNightHijri = null, civilDow = null, nightDow = null, dayMonthLen = null, nightMonthLen = null } = {}) {
  if (!ew || typeof ew !== "object") return { matchDay: false, matchNight: false };
  const resolvedNightDow = Number.isInteger(nightDow) ? nightDow : (Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null);
  const [resolvedDayMLen, resolvedNightMLen] = resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen);
  const mask = resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen);
  return { matchDay: (mask & 1) !== 0, matchNight: (mask & 2) !== 0 };
}

function formatApproxCoords(lat, lng) {
  const la = Number(lat), ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) ? `${la.toFixed(2)}°, ${ln.toFixed(2)}°` : "";
}
function fmtCountdown(ms) {
  const p = ms > 0 ? ms : ms + DAY_MS;
  return `${String(Math.floor(p / 3600000)).padStart(2, "0")}:${String(Math.floor((p % 3600000) / 60000)).padStart(2, "0")}:${String(Math.floor((p % 60000) / 1000)).padStart(2, "0")}`;
}
const CALC_METHOD_LABELS = Object.freeze({
  Jafari: { labelAr: "الجعفري (الافتراضي)", shortAr: "الجعفري" },
  Tehran: { labelAr: "معهد الجيوفيزياء بطهران", shortAr: "طهران" },
  MuslimWorldLeague: { labelAr: "رابطة العالم الإسلامي", shortAr: "رابطة العالم الإسلامي" },
  Egyptian: { labelAr: "الهيئة المصرية العامة للمساحة", shortAr: "الهيئة المصرية" },
  Karachi: { labelAr: "جامعة العلوم الإسلامية بكراتشي", shortAr: "كراتشي" },
  UmmAlQura: { labelAr: "أم القرى (مكة المكرمة)", shortAr: "أم القرى" },
  Dubai: { labelAr: "دبي", shortAr: "دبي" },
  MoonsightingCommittee: { labelAr: "لجنة رؤية الهلال", shortAr: "لجنة رؤية الهلال" },
  NorthAmerica: { labelAr: "أمريكا الشمالية (ISNA)", shortAr: "أمريكا الشمالية (ISNA)" },
  Kuwait: { labelAr: "الكويت", shortAr: "الكويت" },
  Qatar: { labelAr: "قطر", shortAr: "قطر" },
  Singapore: { labelAr: "سنغافورة", shortAr: "سنغافورة" },
  Turkey: { labelAr: "رئاسة الشؤون الدينية التركية", shortAr: "تركيا" },
  Other: { labelAr: "مخصص (زوايا مخصصة)", shortAr: "مخصص" }
});
const CALC_METHODS = CALC_METHOD_IDS.map(id => ({ id, ...CALC_METHOD_LABELS[id] }));
const getCalcMethodMeta = id => CALC_METHODS.find(m => m.id === id) || CALC_METHODS[0];

function getFastingDayRuling(dateKeyOrObj) {
  let m = 0;
  let d = 0;
  if (typeof dateKeyOrObj === "string") {
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(dateKeyOrObj.trim());
    if (match) {
      m = Number(match[1]);
      d = Number(match[2]);
    }
  } else if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    m = Math.trunc(Number(dateKeyOrObj.month) || 0);
    d = Math.trunc(Number(dateKeyOrObj.day) || 0);
  }
  if (m < 1 || m > 12 || d < 1 || d > 30) return "allowed";
  if ((m === 10 && d === 1) || (m === 12 && d === 10)) return "prohibited";
  if (m === 1 && d === 10) return "discouraged";
  if (m === 9) return "obligatory";
  return "allowed";
}

/**
 * تصنيف يوم الصيام (واجب/مستحب) بحسب التاريخ الهجري ويوم الأسبوع.
 * مصدر واحد تستخدمه الصفحة الرئيسية والتنبيهات والإمساكية.
 */
function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
  const m = Math.trunc(Number(month) || 0);
  const d = Math.trunc(Number(day) || 0);
  if (m < 1 || m > 12 || d < 1 || d > 30) return null;

  // أيام لا يُعدّ صيامها: 1 شوال (عيد الفطر)، 10 ذي الحجة (عيد الأضحى)، 10 محرم (عاشوراء).
  const ruling = getFastingDayRuling({ month: m, day: d });
  if (ruling === "prohibited" || ruling === "discouraged") return null;

  if (ruling === "obligatory") {
    return { type: "obligatory", occasion: "", reason: "شهر رمضان", reasons: ["شهر رمضان"] };
  }

  const distinctiveReasons = [];
  const addReason = txt => {
    if (txt && !distinctiveReasons.includes(txt)) distinctiveReasons.push(txt);
  };

  if (m === 1 && d >= 1 && d <= 9) {
    addReason("أول تسعة من محرم");
  } else if (m === 3) {
    if (d === 1) addReason("أول ربيع الأول");
    else if (d === 17) addReason("المولد النبوي");
  } else if (m === 7) {
    if (d === 1) addReason("أول رجب");
    else if (d === 27) addReason("يوم المبعث");
    else if (daysInMonth >= 29 && d === daysInMonth) addReason("آخر يوم من رجب");
  } else if (m === 8) {
    if (d === 1) addReason("أول شعبان");
    else if (daysInMonth >= 29 && d >= daysInMonth - 2) addReason("أواخر شعبان");
  } else if (m === 11 && d === 25) {
    addReason("دحو الأرض");
  } else if (m === 12) {
    if (d === 9) addReason("يوم عرفة");
    else if (d >= 1 && d <= 8) addReason("العشر من ذي الحجة");
    else if (d === 18) addReason("عيد الغدير");
    else if (d === 24) addReason("يوم المباهلة");
  }

  if (d === 13 || d === 14 || d === 15) addReason("الأيام البيض");

  const isWeekly = dow === 1 || dow === 4;
  if (!distinctiveReasons.length && !isWeekly) return null;

  return {
    type: "recommended",
    occasion: distinctiveReasons[0] || "",
    reason: distinctiveReasons[0] || "",
    reasons: distinctiveReasons,
    isWeekly
  };
}

export {
  isValidHijriObj,
  HIJRI_INTL,
  monthLen,
  normalizeHijriOffset,
  addHijriDays,
  applyHijriMonthsTable,
  utcDayToLocalDate,
  compareHijriDates,
  diffHijriDays,
  getHijriDateKey,
  parseHijriDateKey,
  isLegacyGregorianDateKey,
  isValidHijriDateKey,
  addHijriDateKeyDays,
  resolveHijriCivilDate,
  resolveShiftedHijriCivilDate,
  gregorianKeyToHijriKey,
  getFastingDayRuling,
  getFastingDayInfo,
  computeImsakStart,
  computeShuruqStart,
  CARRIED_EVENING_COMPLETION_STATION_IDS,
  resolveCombinedPrayerStarts,
  buildCivilDayScheduleContext,
  computeNafilahStartTimes,
  STANDALONE_TIMED_DEED_RULES,
  collectPassiveAlertTimestamps,
  isNocturnalWindowAnchor,
  resolveHijriOccasionFireTimesMs,
  visitExecutionWindowFireTimesMs,
  resolveBaseAnchorDate,
  resolvePrayerTriggerStartOffset,
  isNightPrayerTrigger,
  matchesWindowHijriDay,
  resolveMonthLengths,
  resolveTimedDeedPhaseMask,
  resolveTimedDeedPhaseMatch,
  formatApproxCoords,
  fmtCountdown,
  CALC_METHODS,
  getCalcMethodMeta
};
