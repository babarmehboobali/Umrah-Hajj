/** 1.1.3 offline emoji picker catalogue (categories). Labels come from chat i18n keys. */
export type EmojiCategory = 'recent' | 'smileys' | 'people' | 'nature' | 'food' | 'travel' | 'objects' | 'symbols';

export const EMOJI_CATEGORIES: ReadonlyArray<{ key: Exclude<EmojiCategory, 'recent'>; icon: string; emoji: string[] }> = [
  { key: 'smileys', icon: '😀', emoji: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🥵 🥶 😵 🤯 🥳 😎 🤓 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠'.split(' ') },
  { key: 'people', icon: '👋', emoji: '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 💪 🦾 👀 🧠 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙋 🙆 🙅 🤷 🤦 🚶 🏃 🧕 👳 👮 👷 💂 🧑‍⚕️ 🧑‍🍳 🧑‍🏫 👪'.split(' ') },
  { key: 'nature', icon: '🌿', emoji: '🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦅 🦉 🐴 🦄 🐝 🦋 🐢 🐍 🐬 🐳 🐟 🌵 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍂 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌙 ⭐ 🌟 ✨ ⚡ 🔥 🌈 ☀️ ⛅ ☁️ 🌧️ ⛈️ ❄️ 💧 🌊'.split(' ') },
  { key: 'food', icon: '🍎', emoji: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🥕 🌽 🌶️ 🥔 🍞 🥐 🧀 🥚 🍳 🥞 🍗 🍖 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥙 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🍚 🍙 🍘 🍦 🍰 🎂 🍫 🍬 🍯 ☕ 🍵 🧃 🥤 💧'.split(' ') },
  { key: 'travel', icon: '✈️', emoji: '🚗 🚕 🚙 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🛻 🚚 🚲 🛵 🏍️ 🛺 🚨 🚆 🚇 🚊 🚉 ✈️ 🛫 🛬 🚁 ⛵ 🚤 🛳️ ⛴️ 🚢 ⚓ ⛽ 🚧 🚦 🗺️ 🧭 🏔️ ⛰️ 🏕️ 🏖️ 🏜️ 🏝️ 🏞️ 🏟️ 🏛️ 🏗️ 🏘️ 🏠 🏡 🏢 🏥 🏦 🏨 🏪 🏫 🕌 🕋 ⛪ 🛕 🕍 ⛩️'.split(' ') },
  { key: 'objects', icon: '💡', emoji: '⌚ 📱 💻 ⌨️ 🖥️ 🖨️ 📷 📹 🎥 📞 ☎️ 📟 📺 📻 🎙️ ⏰ ⏳ 🔋 🔌 💡 🔦 🕯️ 🧯 💰 💳 💎 🧰 🔧 🔨 🔑 🗝️ 🚪 🛏️ 🛋️ 🧳 🎒 👓 🕶️ 🧢 👟 🎁 🎈 🎉 🎊 📦 ✉️ 📩 📝 📌 📍 📎 ✂️ 🔒 🔓 🩹 💊 🩺 🧴 🧼'.split(' ') },
  { key: 'symbols', icon: '❤️', emoji: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 ✅ ☑️ ✔️ ❌ ❎ ➕ ➖ ❗ ❓ ‼️ ⁉️ ⚠️ 🚫 ⛔ 🆘 🆗 🆕 🆒 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🔺 🔻 🔶 🔷 ♻️ ⭕ 💯 🔟 🔢 ▶️ ⏸️ ⏹️ 🔁 🔔 🔕 ☪️ ☮️'.split(' ') },
];

export function categoryEmoji(cat: EmojiCategory, recent: readonly string[]): string[] {
  if (cat === 'recent') return [...recent];
  return EMOJI_CATEGORIES.find((c) => c.key === cat)?.emoji ?? [];
}
