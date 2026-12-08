/**
 * 防汛装备检查记录助手 — 关键业务逻辑测试
 * 直接测试 domain 层纯函数和 local-service 工具函数
 */
import { describe, expect, it } from 'vitest'
import * as warn from '../src/domain/warn'
import * as draft from '../src/domain/draft'
import * as apply from '../src/domain/apply'
import * as giveback from '../src/domain/giveback'
import * as drill from '../src/domain/drill'
import * as exportMod from '../src/domain/export'
import * as unload from '../src/domain/unload'
import { filterRows, runAction } from '../src/api/local-service'
import type { EntryRow } from '../src/data/types'

describe('气象预警 - 装备准备联动', () => {
  it('暴雨预警应建议检查沙袋和水泵', () => {
    const entry: EntryRow = {
      id: 1, status: '待确认', pending: true, abnormal: false,
      预警类型: '暴雨橙色预警', 预警等级: 'II级/严重',
      发布时间: '2026-08-21', 影响区域: '城区',
      预计降水量: '100mm', 接收时间: '2026-08-21 08:00',
      处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.length).toBeGreaterThanOrEqual(2)
    expect(recs.some((r) => r.type === '沙袋')).toBe(true)
    expect(recs.some((r) => r.type === '水泵')).toBe(true)
  })

  it('台风红色预警应建议发电机组和车辆待命', () => {
    const entry: EntryRow = {
      id: 2, status: '待确认', pending: true, abnormal: false,
      预警类型: '台风红色预警', 预警等级: 'I级/特别严重',
      发布时间: '2026-09-01', 影响区域: '全市',
      预计降水量: '200mm', 接收时间: '2026-09-01', 处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.some((r) => r.type === '发电机组')).toBe(true)
    expect(recs.some((r) => r.type === '车辆')).toBe(true)
  })

  it('洪水预警应为最高优先级', () => {
    const entry: EntryRow = {
      id: 3, status: '待确认', pending: true, abnormal: false,
      预警类型: '洪水红色预警', 预警等级: 'I级/特别严重',
      发布时间: '2026-09-01', 影响区域: '北江沿岸',
      预计降水量: '300mm', 接收时间: '2026-09-01', 处置措施: '',
    }
    const recs = warn.equipmentRecommendations(entry)
    expect(recs.some((r) => r.priority === '最高')).toBe(true)
  })
})

describe('离线草稿 - 同步功能', () => {
  it('未同步草稿应正确识别', () => {
    const drafts: EntryRow[] = [
      { id: 1, status: '草稿', pending: true, abnormal: false, 点位编号: 'PT-01', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '否', 文件大小: '2KB', 最后修改: '', 备注: '' },
      { id: 2, status: '待确认', pending: true, abnormal: false, 点位编号: 'PT-02', 创建时间: '2026-08-01', 数据内容: 'test2', 是否同步: '否', 文件大小: '3KB', 最后修改: '', 备注: '' },
      { id: 3, status: '已确认', pending: false, abnormal: false, 点位编号: 'PT-03', 创建时间: '2026-08-01', 数据内容: 'test3', 是否同步: '是', 文件大小: '1KB', 最后修改: '', 备注: '' },
    ]
    const unsynced = draft.unsyncedDrafts(drafts)
    expect(unsynced.length).toBe(2)
  })

  it('已同步草稿不应重复同步', () => {
    const synced: EntryRow = {
      id: 3, status: '已确认', pending: false, abnormal: false,
      点位编号: 'PT-03', 创建时间: '2026-08-01',
      数据内容: 'test', 是否同步: '是', 文件大小: '1KB',
      最后修改: '', 备注: '',
    }
    const result = draft.syncToPatrol(synced)
    expect(result.ok).toBe(false)
  })

  it('草稿域快照应包含同步统计', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '草稿', pending: true, abnormal: false, 点位编号: 'PT-01', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '否', 文件大小: '5KB', 最后修改: '', 备注: '' },
      { id: 2, status: '待确认', pending: true, abnormal: false, 点位编号: 'PT-02', 创建时间: '2026-08-01', 数据内容: 'test', 是否同步: '是', 文件大小: '3KB', 最后修改: '', 备注: '' },
    ]
    const snap = draft.domainSnapshot(rows)
    expect(snap.unsynced).toBe(1)
    expect(snap.synced).toBe(1)
  })
})

describe('装备调用 - 归还流程', () => {
  it('调用归还完整流程应正确计算', () => {
    const applyRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 调用装备: '编织沙袋50kg', 调用数量: 500, 调用目的: '大堤加固', 调用单位: '应急管理局', 申请人: '张主任', 审批人: '刘建国', 调用日期: '2026-06-15' },
    ]
    const givebackRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 调用编号: '编织沙袋50kg', 归还数量: 480, 损耗数量: 20, 归还日期: '2026-07-01', 归还人: '张主任', 接收人: '王强', 备注: '' },
    ]
    const flow = giveback.applyGivebackFlow(applyRows, givebackRows)
    expect(flow.length).toBe(1)
    expect(flow[0].returned).toBe(480)
    expect(flow[0].lost).toBe(20)
    expect(flow[0].completed).toBe(true)
  })
})

describe('导出报告 - 统计数据生成', () => {
  it('应正确生成健康率统计', () => {
    const patrolRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 点位编号: 'PT-01', 检查日期: '2026-08-20', 检查员: '何涛', 装备状态: '正常', 缺损登记: '', 现场照片: '', 备注: '' },
      { id: 2, status: '已确认', pending: false, abnormal: true, 点位编号: 'PT-02', 检查日期: '2026-08-19', 检查员: '陈水根', 装备状态: '异常', 缺损登记: '水泵停机', 现场照片: '', 备注: '' },
    ]
    const damageRows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: true, 装备类型: '沙袋', 缺损数量: 900, 缺损原因: '消耗', 发现日期: '2026-06-20', 报告人: '王强', 补充需求: '补充1000条', 处理状态: '已报批' },
    ]
    const report = exportMod.generateReportData(patrolRows, damageRows, [])
    expect(report.equipmentHealth).toBe('50%')
    expect(report.patrol.total).toBe(2)
  })
})

describe('数据过滤', () => {
  it('filterRows 应支持按字段模糊过滤', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, '仓库名称': '市防汛物资储备中心', '所在地址': '市区沿江路88号', '负责人': '刘建国' },
      { id: 2, status: '已确认', pending: false, abnormal: false, '仓库名称': '北片区防汛物资分库', '所在地址': '城北工业区', '负责人': '赵卫东' },
    ]
    const filtered = filterRows(rows, { '仓库名称': '市防汛' })
    expect(filtered.length).toBe(1)
    expect(filtered[0]['仓库名称']).toBe('市防汛物资储备中心')
  })
})

describe('装备调用验证', () => {
  it('调用数量为0应拒绝', () => {
    const missing = apply.validate({ 调用装备: '沙袋', 调用数量: '0', 调用目的: '测试' })
    expect(missing.length).toBeGreaterThan(0)
  })

  it('必填字段缺失应返回错误', () => {
    const missing = apply.validate({ 调用装备: '', 调用数量: '10', 调用目的: '' })
    expect(missing.length).toBeGreaterThanOrEqual(2)
  })
})

describe('演练记录', () => {
  it('演练记录快照应包含评估分布', () => {
    const rows: EntryRow[] = [
      { id: 1, status: '已确认', pending: false, abnormal: false, 演练日期: '2026-05-15', 演练地点: '北江大堤', 参与人员: '30人', 演练内容: '管涌处置', 演练评估: '良', 改进措施: '', 记录员: '钱秘书' },
      { id: 2, status: '已确认', pending: false, abnormal: false, 演练日期: '2026-06-10', 演练地点: '东湖站', 参与人员: '25人', 演练内容: '断电启动', 演练评估: '优', 改进措施: '', 记录员: '陈水根' },
    ]
    const snap = drill.domainSnapshot(rows)
    expect(snap.evaluation['优']).toBe(1)
    expect(snap.evaluation['良']).toBe(1)
  })
})

// 撤载簿验收场景：原车防A-001撤下6箱（4箱贴防A-002预留签、2箱小车防A-003应急拆运），
// 1箱包装破损由小车办退回，小车返仓交回空箱后核销。
const UL_ROWS: EntryRow[] = [
  { id: 1, status: '待装车', pending: true, abnormal: false, 撤载单号: 'UL-001', 车牌号: '防A-001', 撤下物资: '编织沙袋50kg', 撤载箱数: '4', 已签收箱数: '4', 签收人: '王强', 承运车牌: '防A-002', 处置方式: '等整车配齐', 铅封号: 'QF-8801', 车牌联号: '', 破箱数: '0', 空箱交回: '否', 备注: '' },
  { id: 2, status: '已出门', pending: true, abnormal: false, 撤载单号: 'UL-002', 车牌号: '防A-001', 撤下物资: '编织沙袋50kg', 撤载箱数: '2', 已签收箱数: '2', 签收人: '王强', 承运车牌: '防A-003', 处置方式: '应急拆运', 铅封号: '', 车牌联号: 'WB-3312', 破箱数: '0', 空箱交回: '否', 备注: '' },
  { id: 3, status: '已退回', pending: true, abnormal: true, 撤载单号: 'UL-003', 车牌号: '防A-001', 撤下物资: '编织沙袋50kg', 撤载箱数: '1', 已签收箱数: '1', 签收人: '王强', 承运车牌: '防A-003', 处置方式: '破损退回', 铅封号: '', 车牌联号: '', 破箱数: '1', 空箱交回: '否', 备注: '' },
  { id: 4, status: '待签收', pending: true, abnormal: false, 撤载单号: 'UL-004', 车牌号: '防A-001', 撤下物资: '救生衣', 撤载箱数: '3', 已签收箱数: '0', 签收人: '', 承运车牌: '', 处置方式: '', 铅封号: '', 车牌联号: '', 破箱数: '0', 空箱交回: '否', 备注: '' },
  { id: 5, status: '已签收', pending: true, abnormal: false, 撤载单号: 'UL-005', 车牌号: '防A-005', 撤下物资: '救生衣', 撤载箱数: '3', 已签收箱数: '3', 签收人: '王强', 承运车牌: '', 处置方式: '', 铅封号: '', 车牌联号: '', 破箱数: '0', 空箱交回: '否', 备注: '' },
  { id: 6, status: '待签收', pending: true, abnormal: false, 撤载单号: 'UL-006', 车牌号: '防A-005', 撤下物资: '帐篷', 撤载箱数: '2', 已签收箱数: '0', 签收人: '', 承运车牌: '防A-002', 处置方式: '等整车配齐', 铅封号: '', 车牌联号: '', 破箱数: '0', 空箱交回: '否', 备注: '' },
]

describe('撤载簿 - 一车多笔批量撤下与逐条签收', () => {
  it('同一车牌的多笔撤载单应归集到一起', () => {
    expect(unload.notesOfPlate(UL_ROWS, '防A-001').length).toBe(4)
    expect(unload.notesOfPlate(UL_ROWS, '防A-005').length).toBe(2)
  })

  it('待签收的单可以按实卸件数签收', () => {
    const result = unload.signOffNote(UL_ROWS[3], 3, '王强')
    expect(result.ok).toBe(true)
  })

  it('实卸件数超过撤载箱数应拒绝签收', () => {
    expect(unload.signOffNote(UL_ROWS[3], 5, '王强').ok).toBe(false)
    expect(unload.signOffNote(UL_ROWS[3], 3, '').ok).toBe(false)
  })

  it('非待签收状态不能重复签收', () => {
    expect(unload.signOffNote(UL_ROWS[0], 1, '王强').ok).toBe(false)
  })

  it('撤载箱数、签收数与破箱数应联动校验', () => {
    expect(unload.validate({ 撤载单号: 'UL-1', 车牌号: '防A-001', 撤下物资: '沙袋', 撤载箱数: '6', 已签收箱数: '7' }).some((m) => m.includes('已签收箱数'))).toBe(true)
    expect(unload.validate({ 撤载单号: '', 车牌号: '防A-001', 撤下物资: '', 撤载箱数: '0' }).length).toBeGreaterThanOrEqual(3)
    expect(unload.validate({ 撤载单号: 'UL-1', 车牌号: '防A-001', 撤下物资: '沙袋', 撤载箱数: '6' }).length).toBe(0)
  })
})

describe('撤载簿 - 应急拆运与按车牌查配载', () => {
  const SIGNED_SIX: EntryRow = { id: 9, status: '已签收', pending: true, abnormal: false, 撤载单号: 'UL-000', 车牌号: '防A-001', 撤下物资: '编织沙袋50kg', 撤载箱数: '6', 已签收箱数: '6', 签收人: '王强', 承运车牌: '防A-002', 处置方式: '等整车配齐', 铅封号: '', 车牌联号: '', 破箱数: '0', 空箱交回: '否', 备注: '' }

  it('小车应急拆运2箱后，余4箱仍挂原预留', () => {
    const result = unload.splitForEmergency(SIGNED_SIX, 2, '防A-003')
    expect(result.ok).toBe(true)
    expect(result.parent?.撤载箱数).toBe('4')
    expect(result.parent?.已签收箱数).toBe('4')
    expect(result.child?.承运车牌).toBe('防A-003')
    expect(result.child?.处置方式).toBe('应急拆运')
    expect(result.child?.撤载箱数).toBe('2')
  })

  it('未签收不能拆运，也不能把预留拆光', () => {
    expect(unload.splitForEmergency(UL_ROWS[3], 1, '防A-003').ok).toBe(false)
    expect(unload.splitForEmergency(SIGNED_SIX, 6, '防A-003').ok).toBe(false)
  })

  it('按车牌查：预留签给防A-002的4箱车到即装，不用等货', () => {
    const plan = unload.planForPlate(UL_ROWS, '防A-002')
    expect(plan.loadable.some((i) => i.note === 'UL-001' && i.boxes === 4)).toBe(true)
  })

  it('按车牌查：货还在原车上没卸完，后到的防A-002要等货', () => {
    const plan = unload.planForPlate(UL_ROWS, '防A-002')
    expect(plan.waitingForGoods.some((i) => i.note === 'UL-006' && i.boxes === 2)).toBe(true)
  })

  it('按车牌查：小车不能动他车预留，未派车的签收箱才可装', () => {
    const plan = unload.planForPlate(UL_ROWS, '防A-003')
    expect(plan.reservedElsewhere.some((i) => i.note === 'UL-001' && i.holder === '防A-002')).toBe(true)
    expect(plan.loadable.some((i) => i.note === 'UL-005' && i.boxes === 3)).toBe(true)
  })

  it('包装破损的一箱由承运小车防A-003办退回', () => {
    const plan = unload.planForPlate(UL_ROWS, '防A-003')
    expect(plan.returns.some((i) => i.note === 'UL-003' && i.boxes === 1)).toBe(true)
    expect(unload.returnVehicleFor(UL_ROWS[2])).toBe('防A-003')
    expect(unload.returnVehicleFor(UL_ROWS[4])).toBe('防A-005')
  })

  it('只有待装车且派了车的单才能出门，出门后重送撤载通知', () => {
    expect(unload.departCheck(UL_ROWS[3]).ok).toBe(false)
    const departed = unload.departCheck(UL_ROWS[0])
    expect(departed.ok).toBe(true)
    expect(departed.message).toContain('撤载通知已重送')
  })
})

describe('撤载簿 - 三张实物单核销', () => {
  it('小车空箱未交回时，其装货联还等着交，不能核销', () => {
    const recon = unload.reconcileNote(UL_ROWS, 'UL-002')
    expect(recon.ok).toBe(false)
    expect(recon.pendingSlips).toContain('UL-002')
  })

  it('空箱交回后可核销，但空箱不会恢复成可派的救灾品', () => {
    const returned = UL_ROWS.map((row) => (row.撤载单号 === 'UL-002' ? { ...row, 空箱交回: '是' } : row))
    const recon = unload.reconcileNote(returned, 'UL-002')
    expect(recon.ok).toBe(true)
    expect(recon.pendingSlips).not.toContain('UL-002')
    expect(recon.restocked).toBe(0)
  })

  it('走整车配齐的单缺铅封号不能核销', () => {
    const noSeal = UL_ROWS.map((row) => (row.撤载单号 === 'UL-001' ? { ...row, status: '已出门', 铅封号: '' } : row))
    const recon = unload.reconcileNote(noSeal, 'UL-001')
    expect(recon.missingDocs.some((doc) => doc.includes('铅封号'))).toBe(true)
  })

  it('车辆未实际出门的单不能核销', () => {
    const recon = unload.reconcileNote(UL_ROWS, 'UL-001')
    expect(recon.ok).toBe(false)
    expect(recon.missingDocs.some((doc) => doc.includes('未实际出门'))).toBe(true)
  })

  it('在库可再派箱数只算已签收未离库的完好箱', () => {
    expect(unload.dispatchableBoxes(UL_ROWS)).toBe(7)
    const snap = unload.domainSnapshot(UL_ROWS)
    expect(snap.stagedBoxes).toBe(7)
    expect(snap.brokenBoxes).toBe(1)
    expect(snap.pendingSlips).toBe(1)
  })
})

describe('车辆管理 - 撤载联动', () => {
  it('车上还有撤载单待仓库签收的车辆不能恢复待命', () => {
    const blocked = runAction('vehicle', 1, '提交应急车辆')
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('撤载')
  })

  it('没有待签收撤载单的车辆可以正常确认', () => {
    const allowed = runAction('vehicle', 3, '提交应急车辆')
    expect(allowed.ok).toBe(true)
  })
})