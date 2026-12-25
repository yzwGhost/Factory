import { useState } from 'react';
import type { BuildingNode as BuildingNodeState } from '../domain/types';
import {
  RARITY_LABELS,
  getBuildingDef,
  getItemDef,
  getOreDef,
  getRecipeDef,
  itemName,
} from '../domain/registry';
import { getBuildingToolbarIcon } from '../assets/assetMap';
import { isResourceZoneId, resourceZoneDisplayName } from '../domain/ports';
import { useGameStore } from '../editor/gameStore';
import {
  clampPercent,
  formatRate,
  observationLabel,
} from '../app/format';
import {
  deriveNodeStatus,
  deriveResourceZoneStatus,
  getBuildingActualRate,
  getTheoreticalRatesForBuilding,
} from '../simulation/status';
import { AssetImage } from './AssetImage';
import { ItemGlyph } from './ItemGlyph';

function StatusLabel({ tone, label }: { tone: string; label: string }) {
  return (
    <span className={'runstate runstate--' + tone}>
      <span className="status-pill" data-tone={tone} aria-hidden="true" />
      {label}
    </span>
  );
}

function InventoryBar({
  itemId,
  qty,
  capacity,
  reserved = 0,
}: {
  itemId: string;
  qty: number;
  capacity: number;
  reserved?: number;
}) {
  const item = getItemDef(itemId);
  const percent = clampPercent(qty, capacity);
  const reservedPercent = clampPercent(reserved, capacity);
  return (
    <div className="inv-row">
      <div className="item-box">
        <ItemGlyph itemId={itemId} size={30} />
      </div>
      <div className="inv-main">
        <div className="inv-top">
          <span className="inv-name">{item?.name ?? itemId}</span>
          <span className="mono muted">
            {qty}
            {reserved > 0 ? ' + 预留 ' + reserved : ''} / {capacity}
          </span>
        </div>
        <div className="meter meter--blue" role="presentation">
          <div className="meter__fill" style={{ width: percent + '%' }} />
          {reservedPercent > 0 ? (
            <div
              className="meter__reserved"
              style={{ left: percent + '%', width: reservedPercent + '%' }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ResourceInspector({ zoneId }: { zoneId: string }) {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const clearSelection = useGameStore((state) => state.clearSelection);
  if (!world || !gameState) return null;
  const zone = world.resourceZoneNodes.find((entry) => entry.id === zoneId);
  if (!zone) return null;
  const ore = getOreDef(zone.itemId);
  const status = deriveResourceZoneStatus(world, gameState, zoneId);
  const zoneName = resourceZoneDisplayName(zone);
  const icon = getBuildingToolbarIcon('mining_drill');

  return (
    <aside className="inspector" aria-label="矿区详情" role="dialog">
      <div className="inspector__head">
        <div className="inspector__head-icon">
          <AssetImage
            src={ore ? '/assets/factory/icons/ores/' + ore.iconKey + '.webp' : undefined}
            alt={zoneName}
            width={48}
            height={48}
            fallbackGlyph="◆"
          />
        </div>
        <div className="inspector__title">
          <h2>{zoneName}</h2>
          <div className="mono inspector__id">{zone.id}</div>
        </div>
        <button
          type="button"
          className="icon-button inspector__close"
          aria-label="关闭矿区详情"
          title="关闭"
          onClick={clearSelection}
        >
          ×
        </button>
      </div>
      <div className="panel-scroll">
        <section className="section">
          <div className="section-head">
            <span>供应状态</span>
            <StatusLabel tone={status.tone} label={status.label} />
          </div>
          <div className="pair">
            <div className="stat">
              <div className="stat__label">当前供应率</div>
              <div className="stat__val mono">
                {formatRate(status.actualRatePerMinute)}
                <span className="stat__unit"> /min</span>
              </div>
            </div>
            <div className="stat">
              <div className="stat__label">供应上限</div>
              <div className="stat__val mono">
                {zone.maxRatePerMinute}
                <span className="stat__unit"> /min</span>
              </div>
            </div>
          </div>
          <p className="metric-note">当前供应率按已绑定采矿机近 60 秒实际产出滑动计算；上限不是当前产量。</p>
        </section>
        <section className="section">
          <div className="section-head">
            <span>资源信息</span>
            <span className="muted tiny">固定矿区</span>
          </div>
          <div className="kv-list">
            <div className="kv-row">
              <span>矿种</span>
              <span>{ore?.name ?? zone.itemId}</span>
            </div>
            <div className="kv-row">
              <span>稀有度</span>
              <span>{RARITY_LABELS[zone.rarity]}</span>
            </div>
            <div className="kv-row">
              <span>虚拟矿脉</span>
              <span className="mono">× {zone.depositCount}</span>
            </div>
            <div className="kv-row">
              <span>单矿脉上限</span>
              <span className="mono">{zone.perDepositMaxRatePerMinute} /min</span>
            </div>
            <div className="kv-row">
              <span>已连接采矿机</span>
              <span className="mono">{status.connectedDrills} 台</span>
            </div>
          </div>
        </section>
        <section className="section">
          <div className="section-head">
            <span>运行规则</span>
          </div>
          <p className="body-copy">
            矿区储量为无限，所有连接到本矿区的采矿机共享 {zone.maxRatePerMinute} 件/分钟的上限。
            同类矿种的其它矿区拥有独立额度，虚拟矿脉不单独显示或连接。
          </p>
          <p className="body-copy">
            矿区固定不可移动、不可删除；只能通过右侧输出端口连接采矿机。
          </p>
        </section>
      </div>
      <div className="inspector__footer inspector__footer--static">
        <AssetImage src={icon} alt="" width={20} height={20} fallbackGlyph="▣" />
        <span>固定聚合矿区 · 无限储量</span>
      </div>
    </aside>
  );
}

function recipeInputSummary(building: BuildingNodeState): string {
  const recipe = getRecipeDef(building.recipeId);
  if (!recipe) return '';
  return recipe.inputs.map((input) => itemName(input.itemId) + ' ×' + input.qty).join(' · ');
}

function recipeOutputSummary(building: BuildingNodeState): string {
  const recipe = getRecipeDef(building.recipeId);
  if (!recipe) return '';
  return recipe.outputs.map((output) => itemName(output.itemId) + ' ×' + output.qty).join(' · ');
}

function BuildingInspector({ buildingId }: { buildingId: string }) {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const clearSelection = useGameStore((state) => state.clearSelection);
  const toggleBuildingEnabled = useGameStore((state) => state.toggleBuildingEnabled);
  const openRecipePicker = useGameStore((state) => state.openRecipePicker);
  const openStoragePicker = useGameStore((state) => state.openStoragePicker);
  const requestDeleteNode = useGameStore((state) => state.requestDeleteNode);
  const pendingConfirmOpen = useGameStore((state) => state.pendingConfirm !== null);
  const [expandedNote, setExpandedNote] = useState(false);

  if (!world || !gameState) return null;
  const building = gameState.buildingNodes[buildingId];
  if (!building) return null;
  const def = getBuildingDef(building.definitionId);
  const recipe = building.recipeId ? getRecipeDef(building.recipeId) : undefined;
  const status = deriveNodeStatus(world, gameState, buildingId);
  const actualRate = getBuildingActualRate(gameState, buildingId);
  const theoreticalRates = getTheoreticalRatesForBuilding(world, gameState, building);
  const theoreticalTotal = Object.values(theoreticalRates).reduce((sum, value) => sum + value, 0);
  const icon = getBuildingToolbarIcon(building.definitionId);
  const storageCapacity = def.storageCapacity ?? 1000;
  const stored = building.sharedStorage ?? 0;
  const selectedItem = building.selectedItemId ? getItemDef(building.selectedItemId) : undefined;
  const isRecipeMachine = building.definitionId === 'smelter' || building.definitionId === 'assembler';
  const isDrill = building.definitionId === 'mining_drill';
  const isStorage = building.definitionId === 'storage';
  const boundItemId = isDrill
    ? gameState.connections
        .filter(
          (connection) =>
            connection.targetNodeId === buildingId &&
            isResourceZoneId(world, connection.sourceNodeId),
        )
        .map((connection) => connection.itemId)[0]
    : undefined;
  const boundZone = isDrill
    ? world.resourceZoneNodes.find((zone) =>
        gameState.connections.some(
          (connection) =>
            connection.targetNodeId === buildingId && connection.sourceNodeId === zone.id,
        ),
      )
    : undefined;

  const inputCapacity = def.inputBufferCapacity;
  const outputCapacity = def.outputBufferCapacity;
  const batchProgress = building.batch
    ? recipe && recipe.durationTicks > 0
      ? clampPercent(building.batch.progressTicks, recipe.durationTicks)
      : 0
    : 0;

  const batchNote = building.batch
    ? '批处理进行中'
    : status.code === 'waiting'
      ? '缺少原料'
      : status.code === 'blocked'
        ? '输出空间已满'
        : '等待启动';

  return (
    <aside className="inspector" aria-label="建筑详情" role="dialog">
      <div className="inspector__head">
        <div className="inspector__head-icon">
          <AssetImage src={icon} alt={def.name} width={50} height={50} fallbackGlyph="▣" />
        </div>
        <div className="inspector__title">
          <h2>{def.name}</h2>
          <div className="mono inspector__id">{building.id}</div>
        </div>
        <button
          type="button"
          className="icon-button inspector__close"
          aria-label="关闭建筑详情"
          title="关闭（不影响生产）"
          onClick={clearSelection}
        >
          ×
        </button>
      </div>

      <div className="panel-scroll">
        <section className="section">
          <div className="section-head">
            <span>工作状态</span>
            <StatusLabel tone={status.tone} label={status.label} />
          </div>
          {isStorage ? (
            <div className="pair">
              <div className="stat">
                <div className="stat__label">当前库存</div>
                <div className="stat__val mono">
                  {stored}
                  <span className="stat__unit"> / {storageCapacity}</span>
                </div>
              </div>
              <div className="stat">
                <div className="stat__label">剩余空间</div>
                <div className="stat__val mono">
                  {Math.max(0, storageCapacity - stored)}
                  <span className="stat__unit"> 件</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="pair">
                <div className="stat">
                  <div className="stat__label">实际产量</div>
                  <div className="stat__val mono">
                    {formatRate(actualRate.perMinute)}
                    <span className="stat__unit"> /min</span>
                  </div>
                </div>
                <div className="stat">
                  <div className="stat__label">理论产量</div>
                  <div className="stat__val mono">
                    {formatRate(theoreticalTotal)}
                    <span className="stat__unit"> /min</span>
                  </div>
                </div>
              </div>
              <p className="metric-note">
                {observationLabel(actualRate.observedSeconds)}
                {recipe ? ' · 周期 ' + recipe.durationTicks + ' 秒/批' : ''}
              </p>
            </>
          )}
        </section>

        <section className="section">
          <div className="section-head">
            <span>{isDrill ? '矿区绑定' : isStorage ? '仓储物料' : '当前配方'}</span>
            {isRecipeMachine && recipe ? (
              <span className="muted tiny">{recipe.durationTicks} 秒/批</span>
            ) : null}
          </div>

          {isRecipeMachine ? (
            <>
              <button
                type="button"
                className={'recipe-button' + (recipe ? '' : ' is-empty')}
                onClick={() => openRecipePicker(buildingId)}
                title="选择或更换配方"
              >
                <div className="recipe-symbol" aria-hidden="true">
                  {recipe ? (
                    <ItemGlyph itemId={recipe.outputs[0]?.itemId ?? recipe.id} size={30} />
                  ) : (
                    '◌'
                  )}
                </div>
                <div className="recipe-button__text">
                  <strong>{recipe ? recipe.name : '选择配方'}</strong>
                  <small>
                    {recipe
                      ? '输入 ' + recipeInputSummary(building) + ' → 输出 ' + recipeOutputSummary(building)
                      : '点击为设备配置可用配方'}
                  </small>
                </div>
                <span className="recipe-button__chev" aria-hidden="true">
                  ⌄
                </span>
              </button>
              {recipe ? (
                <>
                  <div className="batch-line">
                    <span>当前批次</span>
                    <span className="mono">
                      {building.batch
                        ? building.batch.progressTicks + ' / ' + recipe.durationTicks + ' 秒'
                        : batchNote}
                    </span>
                  </div>
                  <div className="meter" aria-hidden="true">
                    <div className="meter__fill" style={{ width: batchProgress + '%' }} />
                  </div>
                  {building.batch ? (
                    <p className="metric-note">
                      进度 {Math.round(batchProgress)}% · 原料已扣减并锁定输出空间
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="metric-note">未选择配方时设备不会启动批次，也不会消耗原料。</p>
              )}
            </>
          ) : null}

          {isDrill ? (
            <div className="static-card">
              {boundZone ? (
                <>
                  <div className="item-box">
                    <ItemGlyph itemId={boundZone.itemId} size={30} />
                  </div>
                  <div className="static-card__main">
                    <strong>{resourceZoneDisplayName(boundZone)}</strong>
                    <small>
                      共享上限 {boundZone.maxRatePerMinute}/min · 绑定矿种 {itemName(boundZone.itemId)}
                    </small>
                  </div>
                </>
              ) : (
                <>
                  <div className="item-box item-box--empty" aria-hidden="true">
                    ◌
                  </div>
                  <div className="static-card__main">
                    <strong>未绑定矿区</strong>
                    <small>将矿区输出端口拖到采矿机左侧输入端口即可绑定</small>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {isStorage ? (
            <button
              type="button"
              className={'recipe-button' + (selectedItem ? '' : ' is-empty')}
              onClick={() => openStoragePicker(buildingId)}
              title="选择仓储物料"
            >
              <div className="recipe-symbol" aria-hidden="true">
                {selectedItem ? <ItemGlyph itemId={selectedItem.id} size={30} /> : '◌'}
              </div>
              <div className="recipe-button__text">
                <strong>{selectedItem ? selectedItem.name : '选择存储物料'}</strong>
                <small>
                  {selectedItem
                    ? '仅接收和输出 ' + selectedItem.name + '，切换物料会丢弃现有库存'
                    : '点击为仓库指定唯一物料类型'}
                </small>
              </div>
              <span className="recipe-button__chev" aria-hidden="true">
                ⌄
              </span>
            </button>
          ) : null}
        </section>

        {isRecipeMachine ? (
          <>
            <section className="section">
              <div className="section-head">
                <span>输入库存</span>
                <span className="muted tiny">
                  {recipe ? recipe.inputs.length + ' 种材料' : '每物品上限 ' + inputCapacity}
                </span>
              </div>
              {recipe ? (
                recipe.inputs.map((input) => (
                  <InventoryBar
                    key={input.itemId}
                    itemId={input.itemId}
                    qty={building.inputBuffers[input.itemId] ?? 0}
                    capacity={inputCapacity}
                  />
                ))
              ) : (
                <p className="empty-note">选择配方后显示输入缓存。</p>
              )}
            </section>

            <section className="section">
              <div className="section-head">
                <span>输出库存</span>
                <span className="muted tiny">每物品上限 {outputCapacity}</span>
              </div>
              {recipe ? (
                recipe.outputs.map((output) => (
                  <InventoryBar
                    key={output.itemId}
                    itemId={output.itemId}
                    qty={building.outputBuffers[output.itemId] ?? 0}
                    reserved={building.reservedOutput[output.itemId] ?? 0}
                    capacity={outputCapacity}
                  />
                ))
              ) : (
                <p className="empty-note">选择配方后显示输出缓存。</p>
              )}
            </section>
          </>
        ) : null}

        {isDrill ? (
          <section className="section">
            <div className="section-head">
              <span>输出缓存</span>
              <span className="muted tiny">容量 {outputCapacity}</span>
            </div>
            {boundItemId ? (
              <InventoryBar
                itemId={boundItemId}
                qty={building.outputBuffers[boundItemId] ?? 0}
                capacity={outputCapacity}
              />
            ) : (
              <p className="empty-note">绑定矿区后显示输出缓存。</p>
            )}
            {building.extractionRemainder > 0 ? (
              <p className="metric-note">
                固定点累计 {building.extractionRemainder}/60 件（满 60 结算下一件，不丢小数产量）。
              </p>
            ) : null}
          </section>
        ) : null}

        {isStorage ? (
          <section className="section">
            <div className="section-head">
              <span>仓储库存</span>
              <span className="muted tiny">单一物料 · 容量 {storageCapacity}</span>
            </div>
            {building.selectedItemId ? (
              <InventoryBar
                itemId={building.selectedItemId}
                qty={stored}
                capacity={storageCapacity}
              />
            ) : (
              <p className="empty-note">尚未选择存储物料。</p>
            )}
            <p className="metric-note">
              仓库只使用批准静态图标，不请求工作动画资源；满载时上游会逐级阻塞。
            </p>
          </section>
        ) : null}

        {!isStorage ? (
          <section className="section">
            <div className="section-head">
              <span>近 60 秒实际产量</span>
              <span className="muted tiny">
                {actualRate.observedSeconds > 0
                  ? '观察 ' + actualRate.observedSeconds + ' 秒'
                  : '尚无样本'}
              </span>
            </div>
            <div className="rolling-rate mono">
              {formatRate(actualRate.perMinute)} <span className="stat__unit">件/min</span>
            </div>
            {Object.keys(theoreticalRates).length > 0 ? (
              <div className="theory-list">
                {Object.entries(theoreticalRates).map(([itemId, rate]) => (
                  <span key={itemId} className="theory-chip">
                    理论 {itemName(itemId)} {formatRate(rate)}/min
                  </span>
                ))}
              </div>
            ) : null}
            <p className="metric-note">
              {actualRate.observedSeconds === 0
                ? '设备开始产出后才会出现滚动统计。'
                : observationLabel(actualRate.observedSeconds) +
                  (actualRate.observedSeconds < 60 ? '，不代表长期稳态。' : '。')}
            </p>
          </section>
        ) : null}

        <section className="section section--last">
          <button
            type="button"
            className="text-disclosure"
            aria-expanded={expandedNote}
            onClick={() => setExpandedNote((value) => !value)}
          >
            <span>规则与容量说明</span>
            <span aria-hidden="true">{expandedNote ? '⌃' : '⌄'}</span>
          </button>
          {expandedNote ? (
            <div className="disclosure-body">
              <p>
                {isStorage
                  ? '仓库只存储一种物料，默认容量 1000。变更物料或拆除建筑前会提示移除不兼容连线并丢弃库存。'
                  : '输入/输出缓存每物品上限 60。缺料、暂停或输出已满时不会启动新批次；已启动批次会保留已预留的输出空间。'}
              </p>
              <p>
                暂停运行不会取消进行中的批次，恢复后继续；更换配方、更换矿区绑定或拆除会取消批次并丢弃未完成批次原料。
              </p>
            </div>
          ) : null}
        </section>
      </div>

      <div className="inspector__footer">
        <button
          type="button"
          className={'footer-button' + (building.enabled ? '' : ' footer-button--resume')}
          onClick={() => toggleBuildingEnabled(buildingId)}
        >
          <span aria-hidden="true">{building.enabled ? 'Ⅱ' : '▶'}</span>
          {building.enabled ? '暂停运行' : '恢复运行'}
        </button>
        <button
          type="button"
          className="footer-button footer-button--delete"
          aria-label="拆除建筑"
          title="拆除建筑"
          disabled={pendingConfirmOpen}
          onClick={() => requestDeleteNode(buildingId)}
        >
          ×
        </button>
      </div>
    </aside>
  );
}

export function Inspector() {
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const selectedNodeIds = useGameStore((state) => state.selectedNodeIds);
  if (!world || !gameState || selectedNodeIds.length !== 1) return null;
  const nodeId = selectedNodeIds[0];
  if (isResourceZoneId(world, nodeId)) return <ResourceInspector zoneId={nodeId} />;
  if (gameState.buildingNodes[nodeId]) return <BuildingInspector buildingId={nodeId} />;
  return null;
}

export function SelectionBar() {
  const selectedNodeIds = useGameStore((state) => state.selectedNodeIds);
  const selectedEdgeIds = useGameStore((state) => state.selectedEdgeIds);
  const clearSelection = useGameStore((state) => state.clearSelection);
  const requestDeleteSelection = useGameStore((state) => state.requestDeleteSelection);
  const show =
    selectedNodeIds.length > 0 || selectedEdgeIds.length > 0
      ? selectedNodeIds.length > 1 ||
        selectedEdgeIds.length > 0 ||
        (selectedNodeIds.length === 1 && selectedEdgeIds.length > 0)
      : false;
  if (!show) return null;
  return (
    <div className="selection-bar" role="status">
      <span>
        已选择 {selectedNodeIds.length} 个节点、{selectedEdgeIds.length} 条连接
      </span>
      <button type="button" className="tool-button tool-button--small" onClick={clearSelection}>
        取消选择
      </button>
      <button
        type="button"
        className="tool-button tool-button--small tool-button--danger"
        onClick={requestDeleteSelection}
      >
        删除选中
      </button>
    </div>
  );
}
