import fs from 'fs';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('找不到 GEMINI_API_KEY，請確認 GitHub Secrets 已設定！');
  process.exit(1);
}

// 1. 讀取現有的題庫（如果還沒有，就建立空的）
const DATA_FILE = './data.json';
let allDays = [];
if (fs.existsSync(DATA_FILE)) {
  allDays = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

// 2. 計算今天是第幾天、輪到哪個閱讀主題、以及哪些單字已經教過
const nextDay = allDays.length + 1;
const topics = ['日常生活', '科學', '動物', '文化', '運動', '科技'];
const todayTopic = topics[(nextDay - 1) % topics.length];
const usedWords = allDays.flatMap(d => d.vocab.map(v => v.word));

// 取得台灣日期 (YYYY/MM/DD)
const todayDate = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

// 讀取三大專屬題庫（L5、115-E4 必備、115-E4 認得）
const usedSet = new Set(usedWords.map(w => w.toLowerCase()));
const pickUnusedFromBank = (filePath, sourceTag, count) => {
  if (!fs.existsSync(filePath)) return [];
  const bank = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const unused = (bank.vocab || []).filter(item => !usedSet.has(item.word.toLowerCase()));
  return unused
    .sort(() => Math.random() - 0.5)
    .slice(0, count)
    .map(item => ({ ...item, source: sourceTag }));
};

// 每日自動生成時，從各專屬題庫均勻抽取（共 7 題），其餘 3 題由 AI 從會考 2000 單字補充
const pickedL5 = pickUnusedFromBank('./custom_bank.json', 'L5', 3);
const pickedE4Must = pickUnusedFromBank('./e4_must_bank.json', 'E4_MUST', 2);
const pickedE4Recog = pickUnusedFromBank('./e4_recog_bank.json', 'E4_RECOG', 2);
const pickedAllCustom = [...pickedL5, ...pickedE4Must, ...pickedE4Recog];

let pickedCustomGrammar = null;
if (fs.existsSync('./custom_bank.json')) {
  const bank = JSON.parse(fs.readFileSync('./custom_bank.json', 'utf8'));
  if (bank.grammar && bank.grammar.length > 0 && Math.random() < 0.7) {
    pickedCustomGrammar = bank.grammar[Math.floor(Math.random() * bank.grammar.length)];
  }
}

const customVocabText = pickedAllCustom.length > 0
  ? pickedAllCustom.map(v => `[來源:${v.source}] ${v.word}（中文：${v.zh}${v.note ? '；補充：' + v.note : ''}）`).join('、')
  : '無';

const aiVocabCount = 10 - pickedAllCustom.length;

const grammarInstruction = pickedCustomGrammar
  ? `2. 文法 (grammar)：請務必針對指定文法「${pickedCustomGrammar.title}（規則重點：${pickedCustomGrammar.rule}）」進行教學，用簡單中文講解，附 3 個例句與翻譯，再出 5 題選擇題（每題 4 選項、正確答案索引 0-3、中文解析，以及 1 題用來給答錯學生練習的類似題）。`
  : `2. 文法 (grammar)：挑一個國中會考必考文法重點，用簡單中文講解，附 3 個例句與翻譯，再出 5 題選擇題（每題 4 選項、正確答案索引 0-3、中文解析，以及 1 題用來給答錯學生練習的類似題）。`;

// 3. 給 Gemini 的出題指令
const prompt = `
你是一位親切、用簡單中文教學的台灣國中會考英文家教。
請為第 ${nextDay} 天生成全新的國中會考英文複習內容，並嚴格回傳合法的 JSON 格式。

規則：
1. 單字 (vocab)：總共輸出 10 個單字/片語，包含以下兩部分：
   - 【指定必考 ${pickedAllCustom.length} 題】：請務必完整收錄這 ${pickedAllCustom.length} 個指定單字/片語，保留其對應的 source 標籤（L5、E4_MUST 或 E4_RECOG），並為每個補上正確詞性、KK 音標、中文意思（保留補充註記）以及 2 個國中程度雙例句與翻譯：${customVocabText}。
   - 【AI 補充 ${aiVocabCount} 題】：另外自行挑選 ${aiVocabCount} 個台灣國中會考 2000 單字，將其 source 標籤設為 "2000"，絕對不能與上述指定單字及以下已教過的單字重複：${usedWords.slice(-150).join(', ') || '無'}。
${grammarInstruction}
3. 閱讀 (reading)：一篇約 120 字的國中程度英文短文，今日指定主題為「${todayTopic}」（請盡量自然融入今日單字），附 5 個生字、全文中文翻譯、3 題閱讀理解選擇題，以及一句話中文重點總結。

請嚴格遵守以下 JSON 結構：
{
  "day": ${nextDay},
  "date": "${todayDate}",
  "vocab": [
    {
      "word": "achieve",
      "source": "2000",
      "pos": "v.",
      "kk": "[əˋtʃiv]",
      "zh": "達成、實現",
      "example": "If you study hard, you can achieve your goal.",
      "exampleZh": "如果你努力讀書，你就能達成你的目標。",
      "example2": "She worked very hard to achieve her dream.",
      "example2Zh": "她非常努力工作以實現她的夢想。"
    }
  ],
  "grammar": {
    "title": "文法名稱",
    "explanation": "簡單好懂的中文規則講解",
    "examples": [
      { "en": "英文例句", "zh": "中文翻譯" }
    ],
    "quiz": [
      {
        "q": "題目（底線用 ____ 表示）",
        "options": ["選項A", "選項B", "選項C", "選項D"],
        "answer": 0,
        "explain": "答錯時的中文解析",
        "similar": {
          "q": "答錯後再練一次的類似題",
          "options": ["選項A", "選項B", "選項C", "選項D"],
          "answer": 1,
          "explain": "類似題解析"
        }
      }
    ]
  },
  "reading": {
    "topic": "${todayTopic}",
    "title": "英文標題",
    "content": "約 120 字英文短文",
    "vocab": [
      { "word": "生字", "pos": "詞性", "kk": "[音標]", "zh": "中文" }
    ],
    "translation": "全文中文翻譯",
    "quiz": [
      {
        "q": "閱讀題目",
        "options": ["選項A", "選項B", "選項C", "選項D"],
        "answer": 0,
        "explain": "中文解析"
      }
    ],
    "summary": "一句中文總結文章重點"
  }
}
`;

// 4. 呼叫 Gemini API
async function run() {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });

  if (!res.ok) {
    throw new Error(`API 錯誤: ${res.status} ${await res.text()}`);
  }

  const result = await res.json();
  const text = result.candidates[0].content.parts[0].text;
  const newDayData = JSON.parse(text);

allDays.push(newDayData);
  fs.writeFileSync(DATA_FILE, JSON.stringify(allDays, null, 2), 'utf-8');
  console.log(`✅ 成功生成第 ${nextDay} 天（主題：${todayTopic}）並寫入 data.json！`);

  // 5. 自動幫三大專屬題庫補齊缺少的 KK 音標與雙例句（每次最多處理 35 題）
  await enrichCustomBanks();
}

async function enrichCustomBanks() {
  const bankFiles = ['./custom_bank.json', './e4_must_bank.json', './e4_recog_bank.json'];
  let remainingQuota = 35; // 每次執行最多補 35 題，確保穩定不超時

  for (const filePath of bankFiles) {
    if (remainingQuota <= 0 || !fs.existsSync(filePath)) continue;

    const bank = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (!Array.isArray(bank.vocab)) continue;

    // 找出還沒補齊 example 或 kk 的單字
    const targets = bank.vocab.filter(v => !v.example || !v.kk).slice(0, remainingQuota);
    if (targets.length === 0) continue;

    const listText = targets.map((v, idx) => `${idx + 1}. "${v.word}"（中文：${v.zh}）`).join('\n');
    const enrichPrompt = `
你是一位親切的台灣英文老師。請為以下 ${targets.length} 個英文單字或片語補上 KK 音標與 2 個實用英文例句及中文翻譯。
規則：
- 若為單字或短片語，請提供標準 KK 音標（例如 "[əˋtʃiv]"）；若本身已是完整長句子，kk 可填 ""。
- 例句請貼近台灣國中會考至高一程度，自然好懂。
- 嚴格回傳合法 JSON 陣列，順序與數量必須與下方清單完全一致：

清單：
${listText}

回傳格式範例：
[
  {
    "word": "leave for",
    "kk": "[liv fɔr]",
    "example": "We will leave for Taipei early tomorrow morning.",
    "exampleZh": "我們明天一早就要出發前往台北。",
    "example2": "What time does the train leave for Kaohsiung?",
    "example2Zh": "往高雄的火車幾點出發？"
  }
]`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${API_KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: enrichPrompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });

    if (!res.ok) {
      console.warn(`⚠️ 補齊 ${filePath} 時 API 回傳錯誤：${res.status}`);
      continue;
    }

    const result = await res.json();
    const enrichedList = JSON.parse(result.candidates[0].content.parts[0].text);

    // 將補齊的欄位寫回原題庫物件
    const enrichedMap = new Map(enrichedList.map(item => [item.word.toLowerCase(), item]));
    let updatedCount = 0;

    bank.vocab = bank.vocab.map(v => {
      const match = enrichedMap.get(v.word.toLowerCase());
      if (match && (!v.example || !v.kk)) {
        updatedCount++;
        return {
          ...v,
          kk: v.kk || match.kk || '',
          example: v.example || match.example || '',
          exampleZh: v.exampleZh || match.exampleZh || '',
          example2: v.example2 || match.example2 || '',
          example2Zh: v.example2Zh || match.example2Zh || ''
        };
      }
      return v;
    });

    if (updatedCount > 0) {
      fs.writeFileSync(filePath, JSON.stringify(bank, null, 2), 'utf-8');
      console.log(`✨ 已為 ${filePath} 自動補齊 ${updatedCount} 題 KK 音標與雙例句！`);
      remainingQuota -= updatedCount;
    }
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
