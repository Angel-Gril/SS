import { prisma } from '../lib/prisma.js';
import {
  getOzonWarehouseCoordinates,
  normalizeOzonWarehouseAddressEvidence,
  OzonClient,
} from './ozon-client.js';
import {
  deliveryMethodLogisticsScopeChanged,
  invalidateWarehouseLogisticsScope,
  warehouseLogisticsScopeChanged,
} from './logistics-scope-invalidation.js';

export interface SyncOzonShopWarehousesParams {
  shopId: string;
  userId: string;
  clientId: string;
  apiKey: string;
}

export interface SyncOzonShopWarehousesResult {
  warehouses: any[];
  deliveryMethodsCount: number;
}

export async function syncOzonShopWarehouses(
  params: SyncOzonShopWarehousesParams,
): Promise<SyncOzonShopWarehousesResult> {
  const { shopId, userId, clientId, apiKey } = params;
  const client = new OzonClient({ clientId, apiKey });

  async function fetchAllDeliveryMethods(): Promise<any[]> {
    const all: any[] = [];
    let offset = 0;
    const pageSize = 50;
    for (let i = 0; i < 20; i++) {
      const page = await client.listDeliveryMethods({ limit: pageSize, offset });
      all.push(...page);
      if (page.length < pageSize) break;
      offset += pageSize;
    }
    return all;
  }

  const [warehouses, deliveryMethods] = await Promise.all([
    client.getWarehouseList(),
    fetchAllDeliveryMethods().catch(() => [] as any[]),
  ]);

  const upserted: any[] = [];
  for (const wh of warehouses) {
    const fm = wh.first_mile_type;
    const coordinates = getOzonWarehouseCoordinates(wh);
    const normalizedAddress = normalizeOzonWarehouseAddressEvidence(
      wh,
      String(wh.warehouse_id),
    );
    const normalizedAddressData = normalizedAddress === undefined
      ? {}
      : normalizedAddress === null
        ? { countryCode: null, city: null, zipCode: null }
        : normalizedAddress;
    const warehouseWhere = {
      shopId_platformWarehouseId: {
        shopId,
        platformWarehouseId: String(wh.warehouse_id),
      },
    };
    const warehouseData = {
      name: wh.name,
      type: wh.warehouse_type || (wh.is_rfbs ? 'RFBS' : 'FBS'),
      status: wh.status,
      isRfbs: wh.is_rfbs ?? false,
      isKgt: wh.is_kgt ?? false,
      firstMileType: fm?.first_mile_type || null,
      dropOffPointId: fm?.dropoff_point_id || null,
      dropOffTimeslotId: fm?.dropoff_timeslot_id || null,
      workingDays: wh.working_days as any,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      ...normalizedAddressData,
      phone: wh.phone || null,
      rawData: wh as any,
    };
    const whMethods = deliveryMethods.filter(
      (dm) => String(dm.warehouse_id) === String(wh.warehouse_id),
    );

    const record = await prisma.$transaction(async (tx) => {
      const previousWarehouse = await tx.warehouse.findUnique({
        where: warehouseWhere,
        select: {
          id: true, platformWarehouseId: true, name: true, status: true, type: true,
          countryCode: true, city: true, street: true, zipCode: true,
          latitude: true, longitude: true, firstMileType: true, dropOffPointId: true,
          isRfbs: true, isKgt: true,
        },
      });
      const current = await tx.warehouse.upsert({
        where: warehouseWhere,
        update: warehouseData,
        create: {
          shopId,
          platformWarehouseId: String(wh.warehouse_id),
          ...warehouseData,
        },
      });
      const existingMethods = await tx.shopDeliveryMethod.findMany({
        where: { warehouseId: current.id },
        select: { platformMethodId: true, status: true },
      });
      let methodScopeChanged = false;

      for (const dm of whMethods) {
        const deliveryMethodWhere = {
          warehouseId_platformMethodId: {
            warehouseId: current.id,
            platformMethodId: dm.id,
          },
        };
        const deliveryMethodData = {
          name: dm.name,
          status: dm.status,
          providerId: dm.provider_id,
          providerName: dm.provider_name || null,
          tplDropoffPointId: dm.tpl_dropoff_point_id != null
            ? String(dm.tpl_dropoff_point_id)
            : (dm.tpl_dropoff_point?.code ? String(dm.tpl_dropoff_point.code) : null),
          cutoff: dm.cutoff || null,
          slaCutIn: dm.sla_cut_in || null,
          tplIntegrationType: dm.tpl_integration_type || null,
          dropOffPointAddress: dm.tpl_dropoff_point?.address || null,
          dropOffPointName: dm.tpl_dropoff_point?.name || null,
          rawData: dm as any,
        };
        const previousMethod = await tx.shopDeliveryMethod.findUnique({
          where: deliveryMethodWhere,
          select: {
            name: true,
            status: true,
            providerId: true,
            providerName: true,
            tplDropoffPointId: true,
            cutoff: true,
            slaCutIn: true,
            tplIntegrationType: true,
            dropOffPointAddress: true,
            dropOffPointName: true,
          },
        });
        await tx.shopDeliveryMethod.upsert({
          where: deliveryMethodWhere,
          update: deliveryMethodData,
          create: {
            warehouseId: current.id,
            platformMethodId: dm.id,
            ...deliveryMethodData,
          },
        });
        methodScopeChanged ||= Boolean(
          previousMethod &&
          deliveryMethodLogisticsScopeChanged(previousMethod, deliveryMethodData),
        );
      }

      const returnedMethodIds = new Set(whMethods.map((dm) => Number(dm.id)));
      const missingMethodIds = existingMethods
        .filter((method) =>
          !returnedMethodIds.has(method.platformMethodId) &&
          String(method.status || '').trim().toLowerCase() !== 'missing')
        .map((method) => method.platformMethodId);
      if (missingMethodIds.length > 0) {
        await tx.shopDeliveryMethod.updateMany({
          where: {
            warehouseId: current.id,
            platformMethodId: { in: missingMethodIds },
          },
          data: { status: 'missing' },
        });
        methodScopeChanged = true;
      }

      const originScopeChanged = Boolean(
        previousWarehouse &&
        warehouseLogisticsScopeChanged(
          { ...warehouseData, ...previousWarehouse },
          { ...previousWarehouse, ...warehouseData },
        ),
      );
      if (originScopeChanged || methodScopeChanged) {
        await invalidateWarehouseLogisticsScope(tx, {
          tenantId: userId,
          shopId,
          warehouseId: current.id,
          invalidateOriginBinding: originScopeChanged,
          now: new Date(),
        });
      }
      return current;
    }, { isolationLevel: 'Serializable' });
    upserted.push(record);
  }

  return {
    warehouses: upserted,
    deliveryMethodsCount: deliveryMethods.length,
  };
}
