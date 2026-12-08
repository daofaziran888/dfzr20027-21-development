import type { EntryRow } from '@/data/types'

export const MODULE = 'unload'
export const ENTITY = '撤载单'
export const NAME = '撤载簿'
export const OPERATION_TERM = "仓库签收"
export const FIELDS = ["撤载单号", "车牌号", "撤下物资", "撤载箱数", "已签收箱数", "签收人", "承运车牌", "处置方式", "铅封号", "车牌联号", "破箱数", "空箱交回", "备注"]
export const REQUIRED_FIELDS = ["撤载单号", "车牌号", "撤下物资", "撤载箱数"]
export const STATUS_ORDER = ["待签收", "已签收", "待装车", "已出门", "已退回", "已核销"]
export const ACTION_RULES: Record<string, string> = {"仓库签收": "已签收", "派车装运": "待装车", "出门过磅": "已出门", "退回破损箱": "已退回", "核销撤载单": "已核销"}

// 已签收且未离库的箱才算在库可再装；已出门、已退回、已核销都不再占用库位。
const STAGED_STATUSES = ["已签收", "待装车"]

function intOf(value: unknown): number {
  const parsed = Number(String(value ?? "").trim())
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0
}

function stagedBoxesOf(row: EntryRow): number {
  return Math.max(0, intOf(row["已签收箱数"]) - intOf(row["破箱数"]))
}

export function validate(values: Record<string, string>): string[] {
  const missing = REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
  const boxes = intOf(values["撤载箱数"])
  if (values["撤载箱数"]?.trim() && boxes <= 0) missing.push("撤载箱数必须大于0")
  const signed = intOf(values["已签收箱数"])
  if (signed < 0 || signed > boxes) missing.push("已签收箱数不能大于撤载箱数")
  const broken = intOf(values["破箱数"])
  if (broken < 0 || broken > signed) missing.push("破箱数不能大于已签收箱数")
  const empties = values["空箱交回"]?.trim()
  if (empties && !["是", "否"].includes(empties)) missing.push("空箱交回只能填「是」或「否」")
  return missing
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 一车多笔：归集同一车牌被批量撤下的全部撤载单（手机端多选物资、一次提交的结果）。 */
export function notesOfPlate(rows: EntryRow[], plate: string): EntryRow[] {
  return rows.filter((row) => String(row["车牌号"]) === plate)
}

/** 仓库逐条签收：只收待签收的单，实卸件数不得大于撤载箱数、不得小于已登记破箱数。 */
export function signOffNote(row: EntryRow, signedQty: number, keeper: string): { ok: boolean; message: string } {
  if (row.status !== "待签收") {
    return { ok: false, message: `撤载单${row["撤载单号"]}当前状态「${row.status}」，不能签收` }
  }
  if (!keeper.trim()) return { ok: false, message: "签收人不能为空" }
  if (!Number.isInteger(signedQty) || signedQty <= 0) return { ok: false, message: "签收件数必须大于0" }
  const boxes = intOf(row["撤载箱数"])
  if (signedQty > boxes) return { ok: false, message: `实卸${signedQty}箱超过撤载${boxes}箱，不能签收` }
  if (signedQty < intOf(row["破箱数"])) return { ok: false, message: "签收件数不能少于已登记的破箱数" }
  return { ok: true, message: `仓库已逐条签收${signedQty}箱，核验可再装` }
}

/**
 * 应急拆运：从已签收未离库的撤载单拆出若干箱给小车先走，
 * 余量仍挂原预留（等整车配齐），返回父单与子单的字段补丁（不落库）。
 */
export function splitForEmergency(
  row: EntryRow,
  boxes: number,
  plate: string,
): { ok: boolean; message: string; parent?: Record<string, string>; child?: Record<string, string> } {
  if (!STAGED_STATUSES.includes(row.status)) return { ok: false, message: "只有已签收未离库的撤载单才能应急拆运" }
  if (!plate.trim()) return { ok: false, message: "应急承运车牌不能为空" }
  const staged = stagedBoxesOf(row)
  if (!Number.isInteger(boxes) || boxes <= 0 || boxes >= staged) {
    return { ok: false, message: `拆运箱数必须大于0且小于在库可装${staged}箱，余量要留给原预留` }
  }
  const rest = staged - boxes
  const parent: Record<string, string> = {
    "撤载箱数": String(intOf(row["撤载箱数"]) - boxes),
    "已签收箱数": String(intOf(row["已签收箱数"]) - boxes),
  }
  const child: Record<string, string> = {
    "撤载单号": `${row["撤载单号"]}-拆`,
    "车牌号": String(row["车牌号"] ?? ""),
    "撤下物资": String(row["撤下物资"] ?? ""),
    "撤载箱数": String(boxes),
    "已签收箱数": String(boxes),
    "签收人": String(row["签收人"] ?? ""),
    "承运车牌": plate,
    "处置方式": "应急拆运",
    "铅封号": "",
    "车牌联号": "",
    "破箱数": "0",
    "空箱交回": "否",
    "备注": `由${row["撤载单号"]}应急拆运，余${rest}箱仍挂原预留`,
  }
  return { ok: true, message: `已拆运${boxes}箱给${plate}应急，余${rest}箱仍挂原预留`, parent, child }
}

/** 出门过磅：只有派了车、待装车的单能出门；车辆实际出门后重送撤载通知。 */
export function departCheck(row: EntryRow): { ok: boolean; message: string } {
  if (row.status !== "待装车") return { ok: false, message: `撤载单${row["撤载单号"]}当前状态「${row.status}」，不能出门过磅` }
  const carrier = String(row["承运车牌"] ?? "").trim()
  if (!carrier) return { ok: false, message: "未登记承运车牌，不能出门" }
  return { ok: true, message: `${carrier}实际出门，撤载通知已重送，待交回空箱核销` }
}

/** 破损退回由哪一车办：有承运签的优先承运车，未派车则原车负责。 */
export function returnVehicleFor(row: EntryRow): string {
  return String(row["承运车牌"] ?? "").trim() || String(row["车牌号"] ?? "")
}

export type PlatePlan = {
  plate: string
  loadable: { note: string; material: string; boxes: number }[]
  waitingForGoods: { note: string; material: string; boxes: number }[]
  reservedElsewhere: { note: string; material: string; boxes: number; holder: string }[]
  returns: { note: string; material: string; boxes: number }[]
}

/** 按车牌查配载：哪辆车可以装哪几箱、后到的车是否还要等货、破损件由哪车办退回。 */
export function planForPlate(rows: EntryRow[], plate: string): PlatePlan {
  const plan: PlatePlan = { plate, loadable: [], waitingForGoods: [], reservedElsewhere: [], returns: [] }
  for (const row of rows) {
    const note = String(row["撤载单号"] ?? row.id)
    const material = String(row["撤下物资"] ?? "")
    const carrier = String(row["承运车牌"] ?? "").trim()
    const broken = intOf(row["破箱数"])
    if (broken > 0 && row.status !== "已核销" && returnVehicleFor(row) === plate) {
      plan.returns.push({ note, material, boxes: broken })
    }
    if (row.status === "待签收") {
      // 货还在原车上没卸完签收，挂了此车牌的后到车只能等货。
      if (carrier === plate) plan.waitingForGoods.push({ note, material, boxes: intOf(row["撤载箱数"]) })
      continue
    }
    if (!STAGED_STATUSES.includes(row.status)) continue
    const staged = stagedBoxesOf(row)
    if (staged <= 0) continue
    if (!carrier || carrier === plate) {
      plan.loadable.push({ note, material, boxes: staged })
    } else {
      plan.reservedElsewhere.push({ note, material, boxes: staged, holder: carrier })
    }
  }
  return plan
}

export type Reconciliation = {
  ok: boolean
  missingDocs: string[]
  pendingSlips: string[]
  restocked: number
}

/**
 * 核销核对：对齐三张实物单——大车司机保管的铅封号、小车司机出门过磅的车牌联、
 * 仓管手上的破箱登记；列出还等着交的装货联；空箱交回只是核销凭证，
 * 不会恢复成一箱可派的救灾品（restocked 恒为 0）。
 */
export function reconcileNote(rows: EntryRow[], noteId: string): Reconciliation {
  const row = rows.find((item) => String(item["撤载单号"]) === noteId)
  if (!row) return { ok: false, missingDocs: [`没有找到撤载单${noteId}`], pendingSlips: [], restocked: 0 }
  const missingDocs: string[] = []
  if (row.status === "已核销") {
    missingDocs.push("撤载单已核销，无需重复核销")
  } else if (!["已出门", "已退回"].includes(row.status)) {
    missingDocs.push("车辆未实际出门，撤载通知未重送")
  }
  const carrier = String(row["承运车牌"] ?? "").trim()
  const disposition = String(row["处置方式"] ?? "")
  if (["已出门", "已退回"].includes(row.status) && carrier) {
    if (disposition.includes("整车") && !String(row["铅封号"] ?? "").trim()) missingDocs.push("铅封号（大车司机保管）")
    if (disposition.includes("拆运") && !String(row["车牌联号"] ?? "").trim()) missingDocs.push("过磅车牌联（小车司机）")
  }
  if (intOf(row["破箱数"]) > 0 && !["已退回", "已核销"].includes(row.status)) missingDocs.push("破箱登记（仓管）")
  // 还等着交的装货联：车已出门但空箱未返仓交回，或过磅车牌联未登记。
  const pendingSlips = rows
    .filter((item) => item.status === "已出门")
    .filter((item) => String(item["空箱交回"] ?? "").trim() !== "是" || !String(item["车牌联号"] ?? "").trim())
    .map((item) => String(item["撤载单号"] ?? item.id))
  return { ok: missingDocs.length === 0 && !pendingSlips.includes(noteId), missingDocs, pendingSlips, restocked: 0 }
}

/** 还可再派的在库箱数：已签收未离库的完好箱；空箱、破箱都不算。 */
export function dispatchableBoxes(rows: EntryRow[]): number {
  return rows
    .filter((row) => STAGED_STATUSES.includes(row.status))
    .reduce((sum, row) => sum + stagedBoxesOf(row), 0)
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE, entity: ENTITY, artifact: `${ENTITY}状态记录`,
    count: rows.length, abnormal: rows.filter((row) => row.abnormal).length,
    stagedBoxes: dispatchableBoxes(rows),
    brokenBoxes: rows.reduce((sum, row) => sum + intOf(row["破箱数"]), 0),
    pendingSlips: rows.filter((row) => row.status === "已出门" && String(row["空箱交回"] ?? "").trim() !== "是").length,
    byStatus: Object.fromEntries(STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length])),
  }
}
