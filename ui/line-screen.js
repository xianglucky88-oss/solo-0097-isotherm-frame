import { element } from './dom.js';
import { metrics } from './metrics.js';
import { exportsPanel } from './exports.js';
import { lineSignoffFiles, lineSignoffSvg } from '../domain/line-signoff.js';

function appendTable(host, title, columns, rows) {
    const block = element('section');
    block.className = 'line-table-block';
    const heading = element('h3', title);
    block.append(heading);

    const table = element('table');
    const header = table.createTHead().insertRow();
    for (const label of columns) {
        const cell = element('th', label);
        cell.scope = 'col';
        header.append(cell);
    }
    const body = table.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        for (const value of row)
            tr.append(element('td', value === null || value === undefined || value === '' ? '—' : String(value)));
    }
    block.append(table);
    host.append(block);
}

function joinList(value) {
    return Array.isArray(value) ? value.join('、') : value ?? '—';
}

export function drawLineSignoff(state) {
    const result = state.result;
    const navigationHost = document.querySelector('#workflows');
    navigationHost.replaceChildren();
    const active = element('button', '往返线扫签样');
    active.type = 'button';
    active.setAttribute('aria-pressed', 'true');
    navigationHost.append(active);

    document.querySelector('#view-title').textContent = '往返线扫签样';
    document.querySelector('#notice').textContent = state.message;
    document.querySelector('#description').textContent = result.message
        + ' 仅使用同一趟次；曝光按编码器区间归入同一材料行半开区间；缺行与无效像素不跨接。';

    const signed = result.signedHotSheet;
    metrics([
        ['工单', result.workOrder.id],
        ['工单下限', `${result.workOrder.minHotCells} 格`],
        ['中签热片', signed ? `${signed.cellCount} 格` : '无'],
        ['中签趟次', signed?.passId ?? '—'],
        ['中签材料行', signed ? joinList(signed.occupiedRows) : '—'],
        ['所选曝光', result.selectedExposures.length],
        ['相容温标', result.compatibleScales.length],
        ['候选热片 / 合格', `${result.diagnostics.allSheetCount} / ${result.diagnostics.qualifiedSheetCount}`]
    ]);

    const art = lineSignoffSvg(result);
    const proof = document.querySelector('#proof');
    if (art)
        proof.innerHTML = art.svg;
    else
        proof.replaceChildren();

    exportsPanel(lineSignoffFiles(result));

    const records = document.querySelector('#records');
    records.hidden = false;
    records.replaceChildren();

    appendTable(records, '所选曝光（同一趟次、每行至多一条）',
        ['曝光', '全部原序', '登记原序', '趟次', '方向', '时序', '材料行', '编码器起止', '绝对位移', '增益', '截距', '用途'],
        result.selectedExposures.map(exposure => [
            exposure.id,
            exposure.originalOrder,
            exposure.order,
            exposure.passId,
            exposure.direction === 1 ? '正向' : '反向',
            exposure.sequence,
            exposure.row,
            `${exposure.encoderStart} → ${exposure.encoderEnd}`,
            exposure.absoluteDisplacement,
            exposure.gain,
            exposure.bias,
            exposure.role === 'hot-row' ? '热片行' : '参考/辅助行'
        ])
    );

    appendTable(records, '该组全部相容温标',
        ['温标', '名称', '增益', '截距', '热阈 ℃', '来源', '关联趟次'],
        result.compatibleScales.map(scale => [
            scale.id,
            scale.name,
            scale.gain,
            scale.bias,
            scale.threshold,
            scale.source === 'pass' ? '趟次标定' : '素材温标',
            scale.passId ?? '—'
        ])
    );

    appendTable(records, '热片排序与签样',
        ['排名', '签样', '热片', '格数', '达标', '趟次', '材料行', '格清单', '总位移', '热片行曝光', '计划曝光'],
        result.hotSheets.slice(0, 100).map(sheet => [
            sheet.rank,
            sheet.isSigned ? '★ 中签' : '',
            sheet.id,
            sheet.cellCount,
            sheet.meetsMinimum ? `≥${result.workOrder.minHotCells}` : '未达下限',
            `${sheet.passId}（序 ${sheet.passOrder}）`,
            joinList(sheet.occupiedRows),
            sheet.cellList.flatMap((value, index) => index % 2 === 0 ? [`${value}:${sheet.cellList[index + 1]}`] : []).join('; '),
            sheet.totalAbsoluteDisplacement,
            joinList(sheet.selectedExposureIds),
            joinList(sheet.planSelectedExposureIds)
        ])
    );

    if (result.rejectionRecords.length) {
        appendTable(records, '未采用登记 / 趟次',
            ['类型', '编号', '原因'],
            result.rejectionRecords.map(record => [
                record.kind === 'pass' ? '趟次' : '曝光',
                record.id,
                record.reasons.join('；')
            ])
        );
    }
}
