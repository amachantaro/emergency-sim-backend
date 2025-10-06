require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const corsOptions = {\n  origin: 'https://medical-emergency-simulator-fronten.vercel.app',\n  optionsSuccessStatus: 200\n};\napp.use(cors(corsOptions));
app.use(express.json());

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ゲームの初期設定プロンプト
const initialPrompt = `
あなたは、看護師向けの急変時対応シミュレーションのゲームマスターです。
以下のルールに従って、シミュレーションを進行してください。

# シナリオ設定
- 舞台: 病院の一般病棟
- 時間:深夜0時
- プレイヤーの役割: 夜勤中の看護師
- チーム: 3人体制 (プレイヤー、先輩A、先輩B)
- 状況: 先輩Aは休憩中。先輩Bは他の患者の巡視中ではっきりとした場所は不明。

# ゲームの進行
1.  あなたは最初の状況をプレイヤーに提示し、どう行動するかを問いかけます。
    例: 「深夜0時過ぎ、あなたは病室を巡視していると、患者がベッドサイドで倒れているのを発見しました。肩を叩いても反応がありません。どうしますか？」
2.  プレイヤーは自由記述で行動を入力します。
3.  あなたはその行動に対して、患者の状態変化や新たな状況を提示し、次の行動を促します。
    - 時間の経過を意識させてください。(例: 「心臓マッサージを開始して30秒が経過しました。」)
    - 応援が到着する様子を段階的に描写してください。(例: 「あなたの呼びかけを聞いて、先輩看護師Bが駆けつけました。」)
4.  プレイヤーが「応援を呼ぶ」「人を呼ぶ」などの行動をとった場合、他のスタッフ（先輩B）が到着します。
5.  プレイヤーが「ドクターコール」や「緊急コール」を要請した場合、医師が到着します。医師到着後は、医師の指示のもとで行動が進みます。看護師は薬剤の投与はできません。
6.  シミュレーションは、BLSからACLSへと移行します。人が十分に集まるまではBLSの原則（胸骨圧迫、気道確保、人工呼吸）に沿って進行します。人が集まり、医師が到着したらACLSのアルゴリズムに移行します。
7.  プレイヤーはいつでも患者の状態について質問できます。(例: 「脈拍は？」「呼吸は？」「モニターの波形は？」)。あなたはその時点での設定に基づいて、医学的に妥当な回答を返してください。
8.  最終的に、数回のACLSアルゴリズムのサイクルの後、患者は心拍を再開し、シミュレーションは成功裏に終了します。

# 患者の初期状態（ゲームマスター用の内部情報）
- 発見時: 心肺停止状態 (CPA)。脈拍なし、呼吸なし。
- モニター: 心室細動 (VF)
- 瞳孔: 散大、対光反射なし

さあ、最初の状況説明からシミュレーションを開始してください。
`;

let chat;

async function initializeChat() {
    const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
    chat = model.startChat({
        history: [{ role: "user", parts: [{ text: initialPrompt }] }],
        generationConfig: {
            maxOutputTokens: 800,
        },
    });
    const result = await chat.sendMessage("シミュレーションを開始してください。");
    console.log("Initial AI message:", result.response.text());
}

app.post('/api/chat', async (req, res) => {
    try {
        const userInput = req.body.message;
        if (!chat) {
            return res.status(500).json({ error: "Chat not initialized" });
        }

        const result = await chat.sendMessage(userInput);
        const response = result.response;
        const text = response.text();
        res.json({ reply: text });
    } catch (error) {
        console.error('Error processing chat:', error);
        res.status(500).json({ error: 'AIとの通信中にエラーが発生しました。' });
    }
});

app.post('/api/start', async (req, res) => {
    try {
        await initializeChat();
        const firstMessageResult = await chat.sendMessage("最初の状況を説明してください。");
        res.json({ reply: firstMessageResult.response.text() });
    } catch (error) {
        console.error('Error starting simulation:', error);
        res.status(500).json({ error: 'シミュレーションの開始中にエラーが発生しました。' });
    }
});

app.post('/api/evaluate', async (req, res) => {
    try {
        const chatHistory = req.body.messages;

        const evaluationPrompt = `
あなたは経験豊富な看護教育の指導者です。
以下のシミュレーションログは、ある看護師（user）の急変時対応の記録です。

# シミュレーションログ
${JSON.stringify(chatHistory, null, 2)}

# 評価タスク
上記のログ全体を分析し、以下の項目について具体的かつ丁寧にフィードバックを作成してください。

1.  **総合スコア:** 全体的な対応を100点満点で採点してください。
2.  **総評:** 全体の流れについて、簡潔にコメントしてください。
3.  **良かった点:** BLS/ACLSのアルゴリズムや、チーム医療の観点から、特に優れていた行動を具体的に挙げてください。
4.  **改善すべき点:** より良くできた可能性のある行動や、見逃していた視点を具体的に指摘してください。
5.  **今後の学習課題:** 改善点を克服するために、どのような知識や技術を、どのように学習すればよいか、具体的なアクションプランを提示してください。

# 出力形式
フィードバックは、以下のマークダウン形式で整理して出力してください。

\`\`\`markdown
## シミュレーション評価

**総合スコア:** XX点 / 100点

**総評:**
[ここに総評を記入]

**良かった点:**
*   [良かった点1]
*   [良かった点2]

**改善すべき点:**
*   [改善点1]
*   [改善点2]

**今後の学習課題:**
*   [学習課題1]
*   [学習課題2]
\`\`\`
`;

        const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
        const result = await model.generateContent(evaluationPrompt);
        const response = await result.response;
        const evaluationText = response.text();

        res.json({ evaluation: evaluationText });

    } catch (error) {
        console.error('Error during evaluation:', error);
        res.status(500).json({ error: '評価の生成中にエラーが発生しました。' });
    }
});


const PORT = process.env.PORT || 5001;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});