import Link from 'next/link'
import { compare } from '@/lib/taxCalculations'
import type { InputData } from '@/lib/types'

// トップページの損益分岐表と解説。金額は手入力せず、すべて計算モデルから算出する。

const EXPENSES = 1_000_000
const BLUE = 650_000

const baseInput: InputData = {
  revenue: 0,
  expenses: EXPENSES,
  blueFormDeduction: BLUE,
  familyWorkerSalary: 0,
  hasSpouse: false,
  dependents: 0,
  ideco: 0,
  age: 35,
  directorSalary: 0,
  industryTaxRate: 0.05,
  mortgageDeduction: 0,
  medicalExpenses: 0,
  lifeInsuranceDeduction: 0,
  earthquakeInsurance: 0,
  donationDeduction: 0,
  spouseDirectorSalary: 0,
}

const num = (n: number) => Math.round(n / 10_000).toLocaleString('ja-JP')
const signedNum = (n: number) => {
  const v = Math.round(n / 10_000)
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toLocaleString('ja-JP')}`
}
const man = (n: number) => `${num(n)}万円`
const signedMan = (n: number) => `${signedNum(n)}万円`

// 役員報酬は「青色申告特別控除前の利益 × ratio」を月1万円単位に丸める（損益分岐表の記事と同じ前提）
function simulate(businessIncome: number, hasSpouse: boolean, ratio = 0.5) {
  const directorSalary = Math.round(((businessIncome + BLUE) * ratio) / 120_000) * 120_000
  const result = compare({
    ...baseInput,
    hasSpouse,
    directorSalary,
    revenue: businessIncome + EXPENSES + BLUE,
  })
  return { directorSalary, ...result }
}

// 「その金額以上なら負担差がずっとプラス」になる事業所得（10万円単位、100万円まで探索）
const SEARCH_MIN = 1_000_000
function breakEvenLabel(hasSpouse: boolean): string {
  let lowest: number | null = null
  for (let bi = 30_000_000; bi >= SEARCH_MIN; bi -= 100_000) {
    if (simulate(bi, hasSpouse).savings < 0) break
    lowest = bi
  }
  if (lowest === null) return '該当なし'
  return lowest === SEARCH_MIN ? `${man(SEARCH_MIN)}以下` : `約${man(lowest)}`
}

const ROWS = [3, 4, 5, 6, 7, 8, 10, 12].map((v) => {
  const businessIncome = v * 1_000_000
  return {
    businessIncome,
    single: simulate(businessIncome, false),
    couple: simulate(businessIncome, true),
  }
})

const BREAK_EVEN_SINGLE = breakEvenLabel(false)
const BREAK_EVEN_COUPLE = breakEvenLabel(true)

const EXAMPLE_INCOME = 8_000_000
const example = simulate(EXAMPLE_INCOME, false)
const exampleHigh = simulate(EXAMPLE_INCOME, false, 0.8)
const retained = (r: typeof example) => r.corporation.corporate.income - r.corporation.corporate.total

const BREAKDOWN = [
  {
    label: '個人の所得税・住民税',
    before: example.individual.incomeTax + example.individual.residentTax,
    after: example.corporation.director.incomeTax + example.corporation.director.residentTax,
  },
  {
    label: '事業・会社にかかる税金',
    before: example.individual.businessTax,
    after: example.corporation.corporate.total,
  },
  {
    label: '社会保険料（会社負担も含む）',
    before: example.individual.socialInsurance,
    after: example.corporation.director.socialInsurance + example.corporation.socialInsuranceEmployer,
  },
  {
    label: '合計',
    before: example.individual.total,
    after: example.corporation.totalBurden,
  },
]

const h2 = 'text-base font-bold text-gray-900 mb-2 border-b pb-2'
const th = 'border border-gray-300 px-2 py-2'
const td = 'border border-gray-300 px-2 py-2 text-right whitespace-nowrap'
const link = 'text-blue-600 hover:underline'
const diffColor = (n: number) => (n >= 0 ? 'text-green-700 font-bold' : 'text-red-600')

export default function HomeGuide() {
  return (
    <>
      <section>
        <h2 className={h2}>法人化の損益分岐点の早見表（2026年版）</h2>
        <p>
          事業所得ごとに、税金と社会保険料の年間合計がどう変わるかを、このシミュレーターと同じ計算式で算出しました。
          「差」がプラスなら、法人化したほうが負担が少ないことを示します。
        </p>
        <p className="mt-3 text-xs text-gray-500 text-right">単位：万円／年</p>
        <div className="overflow-x-auto mt-1">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th rowSpan={2} className={`${th} text-left`}>事業所得</th>
                <th colSpan={3} className={`${th} text-center`}>単身</th>
                <th className={`${th} text-center`}>配偶者あり</th>
              </tr>
              <tr className="bg-gray-100">
                <th className={`${th} text-right`}>個人のまま</th>
                <th className={`${th} text-right`}>法人化後</th>
                <th className={`${th} text-right`}>差</th>
                <th className={`${th} text-right`}>差</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.businessIncome}>
                  <th className={`${th} text-left font-medium whitespace-nowrap`}>{num(r.businessIncome)}</th>
                  <td className={td}>{num(r.single.individual.total)}</td>
                  <td className={td}>{num(r.single.corporation.totalBurden)}</td>
                  <td className={`${td} ${diffColor(r.single.savings)}`}>{signedNum(r.single.savings)}</td>
                  <td className={`${td} ${diffColor(r.couple.savings)}`}>{signedNum(r.couple.savings)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-gray-500">
          前提：35歳、経費100万円、青色申告特別控除65万円、個人事業税5%、国民健康保険は新宿区、協会けんぽは東京都の令和8年度料率。
          役員報酬は青色申告特別控除前の利益の50%。配偶者は収入なし。税理士報酬・設立費用・消費税は含みません。
        </p>
        <p className="mt-3">
          この前提で差がプラスになり続ける事業所得の目安は、<strong>単身で{BREAK_EVEN_SINGLE}</strong>、
          <strong>収入のない配偶者がいる世帯で{BREAK_EVEN_COUPLE}</strong>です。
          配偶者がいる世帯で低くなるのは、個人事業主のままだと配偶者の国民年金と国民健康保険料がかかるのに対し、
          法人化して社会保険の扶養に入れば、その分がかからないためです。
        </p>
        <p className="mt-3">
          役員報酬を80%にした場合や、所得2,000万円までの一覧は
          <Link href="/articles/break-even-table" className={`${link} mx-1`}>事業所得別・法人化の損益分岐表</Link>
          で確認できます。
        </p>
      </section>

      <section>
        <h2 className={h2}>差はどこから生まれるのか</h2>
        <p>単身・事業所得{man(EXAMPLE_INCOME)}・役員報酬{man(example.directorSalary)}の場合の内訳です。</p>
        <div className="overflow-x-auto mt-3">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-gray-100">
                <th className={`${th} text-left`}>内訳</th>
                <th className={`${th} text-right`}>個人のまま</th>
                <th className={`${th} text-right`}>法人化後</th>
              </tr>
            </thead>
            <tbody>
              {BREAKDOWN.map((b) => (
                <tr key={b.label} className={b.label === '合計' ? 'font-bold bg-gray-50' : ''}>
                  <th className={`${th} text-left font-medium`}>{b.label}</th>
                  <td className={td}>{man(b.before)}</td>
                  <td className={td}>{man(b.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3">
          利益を「個人の給与」と「会社の利益」に分けることで、個人の所得税・住民税が下がります。
          給与には給与所得控除も使えます。その代わり、会社には法人税などがかかり、社会保険料は本人分と会社分の両方を負担します。
          この増減を差し引きした結果が、法人化の損得です。
        </p>
      </section>

      <section>
        <h2 className={h2}>「負担が減る」と「手取りが増える」は別</h2>
        <p>
          上の例では負担が年{man(example.savings)}減りますが、税引後の利益のうち約{man(retained(example))}は会社に残り、個人が自由に使えるお金ではありません。
          役員報酬を利益の80%（{man(exampleHigh.directorSalary)}）に増やすと会社に残る額は約{man(retained(exampleHigh))}に減り、
          負担の差は{signedMan(exampleHigh.savings)}に変わります。
          生活に必要な金額から役員報酬を決め、そのうえで差を見るのが現実的です。
        </p>
        <p className="mt-3">
          さらに、税理士報酬や会計ソフト代など、法人になると増える費用を差から引いてください。
          たとえば追加費用が年30万円なら（説明用の仮の金額です）、差が30万円を超えて初めて金額面の利点が出ます。
          報酬額の考え方は
          <Link href="/articles/director-salary" className={`${link} mx-1`}>役員報酬の決め方</Link>
          、消費税や設立時期は
          <Link href="/articles/timing" className={`${link} mx-1`}>法人化のタイミング</Link>
          で解説しています。
        </p>
      </section>
    </>
  )
}
