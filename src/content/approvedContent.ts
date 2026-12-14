/**
 * GENERATED FILE: do not edit by hand. ISL fix r2: the APPROVED religious text that a release build may carry.
 *
 * A release bundle replaces src/content/internalReview with an empty stub. Accepted text reaches release only
 * through this module, generated from CONTENT_ACCEPTANCES (the human register plus the separate closed source
 * quotation policy in src/content/contentApprovals.ts) and the internal review fixtures. It holds valid acceptances whose
 * language text still matches its SHA-256 (ISL fix r6: per item, per language, per reviewed version), each with its
 * honest acceptance provenance and the unchanged text of the accepted languages only:
 *
 *   UPDATE_APPROVED_CONTENT=1 node node_modules/jest/bin/jest.js --no-watchman __tests__/islFixR2ApprovedContent
 *
 * The same test, run without the variable, fails when this file and the register differ (an approval added or removed
 * without regenerating, or text edited by hand). See docs/RELEASE_CONTENT_GATE_IMPACT.md.
 *
 * Human religious-review approvals remain separate. The owner decision of 2026-12-13 also permits the closed,
 * exact-hash source_verified_quotation set. Those entries name AI research provenance, never a human reviewer.
 */
export interface ApprovedLocale {
  locale: string;
  textSha256: string;
  reviewer?: string;
  reviewedOn?: string;
  basis?: 'source_verified_quotation';
  ownerDecision?: string;
  verifiedBy?: string;
  verifiedOn?: string;
  status?: 'source_verified';
  sourceRefs?: readonly string[];
  textRelation?: string;
}
export interface ApprovedContentEntry {
  /** ISL fix r6: one approval per language whose current text matched its SHA-256 when this file was generated. */
  approvals: readonly ApprovedLocale[];
  /** The approved languages' text, unchanged from the internal review fixture (field or `<locale>.<string key>` -> text). */
  text: Readonly<Record<string, string>>;
}

export const APPROVED_CONTENT: Readonly<Record<string, ApprovedContentEntry>> = {
  "dua-arabic:hasbunallah": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "cab95be0432ae3dca5f34e96908c2c9197fd3f113eeca88974264e166663b4fd",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/173"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ",
      "transliteration": "Hasbunallahu wa ni'mal-wakil"
    }
  },
  "dua-arabic:jamarat-takbir": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "d04a8507b9759bdb5295190087582a3a8f75eef66ed74519cf859e591a1cbab5",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1751"
        ],
        "textRelation": "standard_formula_for_reported_takbir_action"
      }
    ],
    "text": {
      "arabic": "اللَّهُ أَكْبَرُ",
      "transliteration": "Allahu Akbar"
    }
  },
  "dua-arabic:kaaba-accept": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "2ec6515e14931e9047d67db248089637c0bfe9e5066843dbbbe0b70f2be6f3bc",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/127"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "رَبَّنَا تَقَبَّلْ مِنَّا إِنَّكَ أَنْتَ السَّمِيعُ الْعَلِيمُ",
      "transliteration": "Rabbana taqabbal minna innaka antas-Sami'ul-'Alim"
    }
  },
  "dua-arabic:maqam-ibrahim-ayah": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "5c036489228cd65d342eb4d1ab649e15b2c4a23b989e9afea879bc7500f04042",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/125",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "وَاتَّخِذُوا مِن مَّقَامِ إِبْرَاهِيمَ مُصَلًّى",
      "transliteration": "Wattakhidhu min maqami Ibrahima musalla"
    }
  },
  "dua-arabic:muzdalifah-dhikr": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "8ddff1c65c1ad9146d40351fe927fc18671a55702dd6c85c88d4ab19a225d9b8",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/198",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "فَإِذَا أَفَضْتُم مِّنْ عَرَفَاتٍ فَاذْكُرُوا اللَّهَ عِندَ الْمَشْعَرِ الْحَرَامِ",
      "transliteration": "Fa idha afadtum min 'Arafatin fadhkurullaha 'indal-Mash'aril-Haram"
    }
  },
  "dua-arabic:parents": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "f17e1178c89167ca9dd28df654f780750f8fc893af8378fe35d71d073ea3965c",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/17/24"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "رَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا",
      "transliteration": "Rabbirhamhuma kama rabbayani saghira"
    }
  },
  "dua-arabic:sacrifice": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "488e0c152dcdf250d776bc0d8cc351906df666322b849caa484ba6f7bf08e423",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/abudawud:2810",
          "https://sunnah.com/muslim:1966a"
        ],
        "textRelation": "hadith_quotation_excerpt"
      }
    ],
    "text": {
      "arabic": "بِسْمِ اللَّهِ وَاللَّهُ أَكْبَرُ",
      "transliteration": "Bismillahi wallahu Akbar"
    }
  },
  "dua-arabic:sai-safa": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "da122614bbc0209f1f16249c4cf442d08ab7dddd426e15574d66f44a0ad5f7e3",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/158",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "إِنَّ الصَّفَا وَالْمَرْوَةَ مِنْ شَعَائِرِ اللَّهِ",
      "transliteration": "Innas-Safa wal-Marwata min sha’a’irillah"
    }
  },
  "dua-arabic:steadfast-heart": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "6f92b3be226ed48c6c522518004b035b1c4c456795dcffb96703e1c5133b7831",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/8"
        ],
        "textRelation": "quran_full_verse"
      }
    ],
    "text": {
      "arabic": "رَبَّنَا لَا تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِن لَّدُنكَ رَحْمَةً إِنَّكَ أَنتَ الْوَهَّابُ",
      "transliteration": "Rabbana la tuzigh qulubana ba'da idh hadaitana wa hab lana min ladunka rahmah, innaka antal-Wahhab"
    }
  },
  "dua-arabic:talbiyah": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "aac9bc455081e2463ec16eb440e86dd57a7bf3e3544ccffb5f3747309731e2b4",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1549"
        ],
        "textRelation": "hadith_quotation"
      }
    ],
    "text": {
      "arabic": "لَبَّيْكَ اللَّهُمَّ لَبَّيْكَ، لَبَّيْكَ لَا شَرِيكَ لَكَ لَبَّيْكَ، إِنَّ الْحَمْدَ وَالنِّعْمَةَ لَكَ وَالْمُلْكَ، لَا شَرِيكَ لَكَ",
      "transliteration": "Labbaik Allahumma labbaik, labbaika la sharika laka labbaik, innal-hamda wan-ni'mata laka wal-mulk, la sharika lak"
    }
  },
  "dua-arabic:tawaf-yemeni": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "efe4ea7e51665d2be6c4a7e5cadb1d4b07c6dc6a7b6b727e9308fab5ecff6952",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/201",
          "https://sunnah.com/abudawud:1892"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ",
      "transliteration": "Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina ‘adhaban-nar"
    }
  },
  "dua-arabic:travel": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "56137b5f3cb90b7ecc96b22502f7748b63c021da552538758ba4a09199ae38a6",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/43/13-14",
          "https://sunnah.com/muslim:1342"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ، وَإِنَّا إِلَى رَبِّنَا لَمُنْقَلِبُونَ",
      "transliteration": "Subhanalladhi sakhkhara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina lamunqalibun"
    }
  },
  "dua-arabic:yunus": {
    "approvals": [
      {
        "locale": "ar",
        "textSha256": "3821d92c41a6b36dab9f70a5acd128c7c275b369dc325a66f1d2b24e68c2397f",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/21/87"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "arabic": "لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ إِنِّي كُنْتُ مِنَ الظَّالِمِينَ",
      "transliteration": "La ilaha illa anta subhanaka inni kuntu minaz-zalimin"
    }
  },
  "dua-meaning:hasbunallah:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "b06f8900c3a66a13125cd008e7d34fbab390f30703e44f4a16e9490016ed5b7b",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/173"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "Allah is sufficient for us, and He is the best disposer of affairs."
    }
  },
  "dua-meaning:hasbunallah:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "0c23257ae4912deb37a63af586f9ab3151fce7b49cffecefb6bf780fde8d11e9",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/173"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "ہمیں اللہ کافی ہے اور وہ بہترین کارساز ہے۔"
    }
  },
  "dua-meaning:jamarat-takbir:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "9a5dbf17beedc61c35bcb8af4a650a165d6cc7fe4954d4519f04a00d16699528",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1751"
        ],
        "textRelation": "standard_formula_for_reported_takbir_action"
      }
    ],
    "text": {
      "meaning": "Allah is the Greatest."
    }
  },
  "dua-meaning:jamarat-takbir:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "0363353bda4164163cf78671c488804241e2560202d34156431ab2de3dd12723",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1751"
        ],
        "textRelation": "standard_formula_for_reported_takbir_action"
      }
    ],
    "text": {
      "meaning": "اللہ سب سے بڑا ہے۔"
    }
  },
  "dua-meaning:kaaba-accept:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "5713e2679cef6af0896ae17a5557153a06e353dd1094c95a01dc37d6e6b2c4a9",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/127"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "Our Lord, accept this from us. You are the All-Hearing, the All-Knowing."
    }
  },
  "dua-meaning:kaaba-accept:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "0ce4e35a4baa78d3e412b37634b5f6fac09d12e6d261bcddc351165f69039372",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/127"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "اے ہمارے رب! ہم سے قبول فرما، بے شک تو سننے والا، جاننے والا ہے۔"
    }
  },
  "dua-meaning:maqam-ibrahim-ayah:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "9d14f46ea6718c5e1b1821f12f8de05e99dbe77d816bf65e9e65525576d16f67",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/125",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "And take the Station of Ibrahim as a place of prayer."
    }
  },
  "dua-meaning:maqam-ibrahim-ayah:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "575b93727f206c91acb6522b7229fa919864b3454e21e25de3619f50d32b0877",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/125",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "اور مقامِ ابراہیم کو نماز کی جگہ بناؤ۔"
    }
  },
  "dua-meaning:muzdalifah-dhikr:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "8f9404cc5e4113198169a294de0ee8c1dac338a9fdd377d2d24ea338accc2da2",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/198",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "When you depart from Arafat, remember Allah at al-Mash'ar al-Haram."
    }
  },
  "dua-meaning:muzdalifah-dhikr:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "a3a9d5a02b9a1d878c8194bf451fc5441420438e45d17da9929d3a0c7df57a81",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/198",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "جب تم عرفات سے لوٹو تو مشعرِ حرام کے پاس اللہ کو یاد کرو۔"
    }
  },
  "dua-meaning:parents:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "3c4be3057f3f90130709f7b6526ac55e7f95ff0ab47dc68bc61fc1155102ae1a",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/17/24"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "My Lord, have mercy on them as they raised me when I was small."
    }
  },
  "dua-meaning:parents:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "f2479ac3cc93d972e112f2ea62494765fc6f1195fd1aac5668c7a43ae955ed72",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/17/24"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "اے میرے رب! ان دونوں پر رحم فرما جیسے انہوں نے بچپن میں میری پرورش کی۔"
    }
  },
  "dua-meaning:sacrifice:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "f8a9594caf0837b1fcd1a2fc6885ba413bafa35c23263176b38e973531214812",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/abudawud:2810",
          "https://sunnah.com/muslim:1966a"
        ],
        "textRelation": "hadith_quotation_excerpt"
      }
    ],
    "text": {
      "meaning": "In the name of Allah, and Allah is the Greatest."
    }
  },
  "dua-meaning:sacrifice:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "c6dc9860f845e1f224d4b219cdb2673a4f5a7d5b649e6bd6c6b021103a0fbafa",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/abudawud:2810",
          "https://sunnah.com/muslim:1966a"
        ],
        "textRelation": "hadith_quotation_excerpt"
      }
    ],
    "text": {
      "meaning": "اللہ کے نام سے، اور اللہ سب سے بڑا ہے۔"
    }
  },
  "dua-meaning:sai-safa:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "cc7ae4dc2c37771fe9d1f3854e0128cbc92a3aa2e9e5f037bf8329c8573dc050",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/158",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "Indeed, Safa and Marwa are among the symbols of Allah."
    }
  },
  "dua-meaning:sai-safa:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "66d195e48ae2e77722e12953433fd97b9fe631d31b3ef95bcd4ad199f2f52f2b",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/158",
          "https://sunnah.com/muslim:1218a"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "بے شک صفا اور مروہ اللہ کی نشانیوں میں سے ہیں۔"
    }
  },
  "dua-meaning:steadfast-heart:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "d7a3fea3f4cba06d7b70dc25276315340a29eac99f4bc251e07f2156e565613b",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/8"
        ],
        "textRelation": "quran_full_verse"
      }
    ],
    "text": {
      "meaning": "Our Lord, do not let our hearts deviate after You have guided us, and grant us mercy from Yourself. You are the Bestower."
    }
  },
  "dua-meaning:steadfast-heart:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "451d8c6be6997dfdd2c66ef1b6bf858460d06dcd1679fcc1788f7720c4d68e93",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/3/8"
        ],
        "textRelation": "quran_full_verse"
      }
    ],
    "text": {
      "meaning": "اے ہمارے رب! ہدایت دینے کے بعد ہمارے دلوں کو ٹیڑھا نہ کر اور ہمیں اپنے پاس سے رحمت عطا فرما، بے شک تو بہت عطا کرنے والا ہے۔"
    }
  },
  "dua-meaning:talbiyah:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "2a94982815abea1b53c2293e68f765f4c0fa267f1a9bde1f76cdfe83db53fda5",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1549"
        ],
        "textRelation": "hadith_quotation"
      }
    ],
    "text": {
      "meaning": "Here I am, O Allah, here I am. Here I am, You have no partner, here I am. All praise, blessings and dominion are Yours. You have no partner."
    }
  },
  "dua-meaning:talbiyah:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "3e9ca68a63a8464db8fbf6ee4769c4d6fb6209d63f13730a9bff6468dc3024e9",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://sunnah.com/bukhari:1549"
        ],
        "textRelation": "hadith_quotation"
      }
    ],
    "text": {
      "meaning": "حاضر ہوں اے اللہ، میں حاضر ہوں۔ حاضر ہوں، تیرا کوئی شریک نہیں، میں حاضر ہوں۔ بے شک ساری تعریف، نعمت اور بادشاہی تیری ہے، تیرا کوئی شریک نہیں۔"
    }
  },
  "dua-meaning:tawaf-yemeni:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "a138f9e2e237b15eaa95a926e479a1586d6943588d7d6f4a2b431e1102d7444d",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/201",
          "https://sunnah.com/abudawud:1892"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "Our Lord, grant us good in this world and good in the Hereafter, and protect us from the punishment of the Fire."
    }
  },
  "dua-meaning:tawaf-yemeni:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "551d2c925e7be93e84e3b2756b2a345e8bcd4595141b0af1b197d0509e304a95",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/2/201",
          "https://sunnah.com/abudawud:1892"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "اے ہمارے رب! ہمیں دنیا میں بھلائی دے اور آخرت میں بھی بھلائی دے، اور ہمیں آگ کے عذاب سے بچا۔"
    }
  },
  "dua-meaning:travel:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "57c762e4dfd233b500b4f2a48636bd11d2fcd22288da344b23bb5c31293c9023",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/43/13-14",
          "https://sunnah.com/muslim:1342"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "Glory be to the One who has subjected this to us, and we could not have brought it under our control. And to our Lord we will surely return."
    }
  },
  "dua-meaning:travel:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "aa0ee25b649fd48a5772f32c23d87088bfaa4bc74f0d5a385c1ffab16a851f46",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/43/13-14",
          "https://sunnah.com/muslim:1342"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "پاک ہے وہ ذات جس نے اسے ہمارے لیے مسخر کر دیا، ورنہ ہم اسے قابو میں لانے والے نہ تھے، اور بے شک ہم اپنے رب کی طرف لوٹنے والے ہیں۔"
    }
  },
  "dua-meaning:yunus:en": {
    "approvals": [
      {
        "locale": "en",
        "textSha256": "7ed08892d1abaaafca2eb90cfb8f67fbcb39f315aafebad9675a60d6df7a6c7d",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/21/87"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "There is no god but You, glory be to You; I have indeed been of the wrongdoers."
    }
  },
  "dua-meaning:yunus:ur": {
    "approvals": [
      {
        "locale": "ur",
        "textSha256": "d2da53d59867e552f98a3236dac64adce8e5421cf002aecf8acdbe444ff1ad9c",
        "basis": "source_verified_quotation",
        "ownerDecision": "2026-12-13-source-verified-core-duas",
        "verifiedBy": "OpenAI ChatGPT research",
        "verifiedOn": "2026-12-13",
        "status": "source_verified",
        "sourceRefs": [
          "https://quran.com/21/87"
        ],
        "textRelation": "quran_excerpt"
      }
    ],
    "text": {
      "meaning": "تیرے سوا کوئی معبود نہیں، تو پاک ہے، بے شک میں ہی ظالموں میں سے تھا۔"
    }
  }
};
