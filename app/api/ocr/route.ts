import { ApiError, GoogleGenAI } from '@google/genai'
import { NextRequest, NextResponse } from 'next/server'

const PROMPT = `この書類は日本の確定申告書や収支内訳書・青色申告決算書のいずれかです。
以下の手順でJSONを返してください。説明文は不要でJSONのみ返してください。

【確定申告書B 第一表の場合の読み取り方】
- revenue: 「収入金額等」→「事業」→「営業等」の欄（①またはア）の金額
- businessIncome: 「所得金額等」→「事業」→「営業等」の欄（①）の金額
- blueFormDeduction: 「青色申告特別控除額」欄（⑲または59番付近）の金額
- familyWorkerSalary: 「専従者給与（控除）額の合計額」欄（⑱または58番付近）の金額
- medicalExpenses: 「所得から差し引かれる金額」→「医療費控除」欄の金額
- lifeInsuranceDeduction: 「所得から差し引かれる金額」→「生命保険料控除」欄の金額
- earthquakeInsurance: 「所得から差し引かれる金額」→「地震保険料控除」欄の金額
- mortgageDeduction: 右側「税金の計算」欄の「住宅借入金等特別控除」（③④番付近）の金額。※この欄は通常0〜50万円程度。「課税される所得金額」③①や「税額」③②と混同しないこと。住宅ローンがない場合は記載がないため null で返すこと
- donationDeduction: 「所得から差し引かれる金額」→「寄附金控除」欄の金額（ふるさと納税等）
※ expenses（経費合計）は第一表に載っていないため null で返すこと

【収支内訳書・青色申告決算書の場合の読み取り方】
- revenue: 「売上（収入）金額」の合計
- expenses: 「経費合計」の金額
- blueFormDeduction: 「青色申告特別控除額」の金額
- familyWorkerSalary: 「専従者給与」の金額
※ businessIncome・medicalExpenses・lifeInsuranceDeduction・earthquakeInsurance・mortgageDeduction・donationDeduction は null で返すこと

返すJSONの形式（数値はカンマなしの整数、読み取れない場合は null）:
{
  "revenue": 数値またはnull,
  "expenses": 数値またはnull,
  "businessIncome": 数値またはnull,
  "blueFormDeduction": 数値またはnull,
  "familyWorkerSalary": 数値またはnull,
  "medicalExpenses": 数値またはnull,
  "lifeInsuranceDeduction": 数値またはnull,
  "earthquakeInsurance": 数値またはnull,
  "mortgageDeduction": 数値またはnull,
  "donationDeduction": 数値またはnull
}`

export async function POST(req: NextRequest) {
  if (!process.env.GEMINI_API_KEY) {
    console.error('[OCR] GEMINI_API_KEY is not set')
    return NextResponse.json({ error: UNAVAILABLE_MESSAGE }, { status: 503 })
  }

  try {
    const formData = await req.formData()
    const file = formData.get('file') as File
    if (!file) {
      return NextResponse.json({ error: 'ファイルがありません' }, { status: 400 })
    }

    const bytes = await file.arrayBuffer()
    const base64 = Buffer.from(bytes).toString('base64')
    const isPdf = file.type === 'application/pdf'

    const mimeType = isPdf
      ? 'application/pdf'
      : (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)
          ? file.type
          : 'image/jpeg') as string

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    const result = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: [{ inlineData: { mimeType, data: base64 } }, { text: PROMPT }],
    })

    const text = (result.text ?? '').trim()

    // 読み取った内容（利用者の収入・控除額など）は、エラー時も含めてログに出力しないこと
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (!jsonMatch) {
      console.error('[OCR] JSON not found in response')
      return NextResponse.json(
        { error: '書類の数値を読み取れませんでした。明るく鮮明な画像で撮り直すか、下の欄に直接入力してください。' },
        { status: 422 }
      )
    }

    const extracted = JSON.parse(jsonMatch[0])

    // 確定申告書B 第一表の場合: 経費合計を逆算（売上高 - 事業所得 - 青色申告控除）
    if (extracted.expenses == null && extracted.revenue != null && extracted.businessIncome != null) {
      const blue = extracted.blueFormDeduction ?? 0
      const calc = extracted.revenue - extracted.businessIncome - blue
      extracted.expenses = calc > 0 ? calc : null
    }

    // 住宅ローン控除の異常値チェック（最大50万円程度。それ超は課税所得等との誤認識）
    if (extracted.mortgageDeduction != null && extracted.mortgageDeduction > 500_000) {
      console.warn('[OCR] mortgageDeduction too large, likely misread')
      extracted.mortgageDeduction = null
    }

    return NextResponse.json({ data: extracted })
  } catch (err) {
    // 利用者には平易な文だけ返す。JSON解析エラーなどの文言には読み取った金額が含まれうるため、
    // 詳細をログに残すのは Gemini API 自体のエラーだけにし、それ以外はエラーの種類のみ記録する
    const msg = err instanceof Error ? err.message : String(err)
    const status = err instanceof ApiError ? err.status : undefined
    console.error('[OCR] Error:', status ?? '', err instanceof ApiError ? msg : err instanceof Error ? err.name : 'unknown')
    return NextResponse.json({ error: toUserMessage(msg, status) }, { status: 500 })
  }
}

const UNAVAILABLE_MESSAGE =
  '自動読み取り機能は現在ご利用いただけません。お手数ですが、下の欄に数値を直接入力してください。'

function toUserMessage(msg: string, status?: number): string {
  // APIキー無効・権限エラー・モデル提供終了（運営側の設定の問題）
  if (status === 401 || status === 403 || status === 404 || /API key|API_KEY|PERMISSION_DENIED/i.test(msg)) {
    return UNAVAILABLE_MESSAGE
  }
  // 利用上限・混雑
  if (status === 429 || status === 503 || /quota|RESOURCE_EXHAUSTED|overloaded|UNAVAILABLE/i.test(msg)) {
    return 'ただいま混み合っています。少し時間をおいてから、もう一度お試しください。'
  }
  return '読み取りに失敗しました。時間をおいて再度お試しいただくか、下の欄に数値を直接入力してください。'
}
