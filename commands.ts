/**
 * Registro de comandos del panel de gestión: cada comando valida su entrada con Zod
 * y delega en una función pura del dominio que devuelve `Changes`.
 */
import { z } from 'zod'
import type { Changes, Ctx, Snapshot } from '#/domain/types'
import * as costs from '#/domain/costs'
import * as shared from '#/domain/shared'
import * as activity from '#/domain/activity'
import * as menu from '#/domain/menu'
import * as tpv from '#/domain/tpv'
import * as res from '#/domain/reservations'
import * as table from '#/domain/tableService'
import * as web from '#/domain/webRequests'
import * as exp from '#/domain/expenses'
import crypto from 'node:crypto'

const numLike = z.union([z.string(), z.number()])
const id = z.string().min(1).max(100)
const optStr = z.string().max(2000).optional()

interface Command<TSchema extends z.ZodType> {
  schema: TSchema
  run: (snap: Snapshot, input: z.infer<TSchema>, ctx: Ctx) => Changes
}
const cmd = <TSchema extends z.ZodType>(
  schema: TSchema,
  run: Command<TSchema>['run'],
): Command<TSchema> => ({ schema, run })

export const commands = {
  // Productos y compras
  saveProduct: cmd(
    z.object({
      id: id.optional(),
      name: z.string().max(200),
      unit: z.enum(['g', 'ml', 'ud']),
      merma: numLike,
      defaultQty: numLike.optional(),
      minQty: numLike.optional(),
    }),
    costs.saveProduct,
  ),
  savePurchase: cmd(
    z.object({
      id: id.optional(),
      productId: id,
      qty: numLike,
      unit: z.enum(['g', 'kg', 'ml', 'L', 'ud']),
      price: numLike,
      tax: numLike,
      priceMode: z.enum(['incluido', 'excluido']),
      supplier: optStr,
      date: optStr,
    }),
    costs.savePurchase,
  ),
  removePurchase: cmd(z.object({ id }), (s, d) =>
    costs.removePurchase(s, d.id),
  ),
  saveGroup: cmd(
    z.object({
      id: id.optional(),
      name: z.string().max(200),
      productId: id,
      type: z.enum(['ciclo', 'mensual']),
      quantity: numLike,
      servings: numLike,
      description: optStr,
    }),
    costs.saveGroup,
  ),
  removeGroup: cmd(z.object({ id }), (s, d) => costs.removeGroup(s, d.id)),
  openCycle: cmd(z.object({ groupId: id, date: optStr }), shared.openCycle),
  closeCycle: cmd(
    z.object({ id, endDate: z.string(), servings: optStr }),
    shared.closeCycle,
  ),
  reopenCycle: cmd(z.object({ id }), (s, d) => shared.reopenCycle(s, d.id)),
  savePeriod: cmd(
    z.object({
      groupId: id,
      month: z.string(),
      opening: numLike,
      openingValue: numLike,
      ending: numLike,
      other: numLike,
      servings: optStr,
    }),
    shared.savePeriod,
  ),
  removePeriod: cmd(z.object({ id }), (s, d) => shared.removePeriod(s, d.id)),
  decide: cmd(
    z.object({
      sourceId: id,
      sourceType: z.enum(['ciclo', 'periodo']),
      approve: z.boolean(),
    }),
    shared.decide,
  ),
  recordCount: cmd(
    z.object({ productId: id, counted: numLike, reason: optStr }),
    activity.recordCount,
  ),

  // Recetas
  saveRecipe: cmd(
    z.object({
      id: id.optional(),
      name: z.string().max(200),
      servings: numLike,
      description: optStr,
    }),
    costs.saveRecipe,
  ),
  removeRecipe: cmd(z.object({ id }), (s, d) => costs.removeRecipe(s, d.id)),
  saveIngredient: cmd(
    z.object({
      recipeId: id,
      id: id.optional(),
      productId: id,
      qty: numLike,
      mode: z.enum(['bruto', 'neto']),
      scope: z.enum(['lote', 'racion']).optional(),
    }),
    costs.saveIngredient,
  ),
  removeIngredient: cmd(z.object({ recipeId: id, id }), (s, d) =>
    costs.removeIngredient(s, d.recipeId, d.id),
  ),
  linkGroup: cmd(z.object({ recipeId: id, groupId: id }), (s, d) =>
    costs.linkGroup(s, d.recipeId, d.groupId),
  ),
  unlinkGroup: cmd(z.object({ recipeId: id, groupId: id }), (s, d) =>
    costs.unlinkGroup(s, d.recipeId, d.groupId),
  ),
  addEvent: cmd(
    z.object({
      kind: z.enum(['venta', 'no-venta']),
      recipeId: id,
      qty: numLike,
      date: optStr,
      salePrice: optStr,
    }),
    costs.addEvent,
  ),
  removeEvent: cmd(z.object({ id }), (s, d) => costs.removeEvent(s, d.id)),

  // Carta
  saveMenuItem: cmd(
    z.object({
      id: id.optional(),
      name: z.string().max(200),
      category: optStr,
      price: numLike,
      tax: numLike,
      description: optStr,
      tpvCode: optStr,
      recipeId: optStr,
      active: z.boolean(),
      visibleWeb: z.boolean(),
      allergens: z.array(z.string().max(30)).max(20),
    }),
    menu.saveMenuItem,
  ),
  toggleMenuArchive: cmd(z.object({ id }), (s, d) =>
    menu.toggleMenuArchive(s, d.id),
  ),

  // TPV
  reviewMismatch: cmd(
    z.object({ id, note: z.string().max(1000) }),
    tpv.reviewMismatch,
  ),
  linkTpvCode: cmd(
    z.object({ code: z.string().max(100), menuId: id }),
    (s, d) => tpv.linkTpvCode(s, d),
  ),

  // Sala y reservas
  saveTable: cmd(
    z.object({
      id: id.optional(),
      name: z.string().max(60),
      zone: optStr,
      shape: z.enum(['rect', 'round']),
      combinable: z.boolean(),
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().optional(),
      h: z.number().optional(),
    }),
    res.saveTable,
  ),
  moveTable: cmd(
    z.object({
      id,
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number(),
    }),
    (s, d) => res.moveTable(s, d),
  ),
  saveSettings: cmd(
    z.object({
      lunchStart: z.string(),
      lunchEnd: z.string(),
      dinnerStart: z.string(),
      dinnerEnd: z.string(),
      duration: z.number(),
      onlineMax: z.number(),
      retentionMonths: z.number(),
      replyMinutes: z.number(),
      offerMinutes: z.number(),
      closedDays: z.array(z.number()),
      restaurantName: z.string().max(100),
    }),
    (s, d) => res.saveSettings(s, d),
  ),
  createBooking: cmd(
    z.object({
      name: z.string().max(200),
      phone: optStr,
      email: optStr,
      party: numLike,
      date: z.string(),
      time: z.string(),
      duration: numLike,
      source: z.enum(['phone', 'walk_in', 'web']),
      notes: optStr,
      tableChoice: z.string().max(400),
      overrideHours: z.boolean().optional(),
    }),
    res.createBooking,
  ),
  updateBooking: cmd(
    z.object({
      id,
      name: z.string().max(200),
      phone: optStr,
      email: optStr,
      party: numLike,
      date: z.string(),
      time: z.string(),
      duration: numLike,
      source: z.enum(['phone', 'walk_in', 'web']),
      status: z.enum([
        'booked',
        'confirmed',
        'seated',
        'completed',
        'no_show',
        'cancelled',
      ]),
      notes: optStr,
      tableChoice: z.string().max(400),
      overrideHours: z.boolean().optional(),
    }),
    res.updateBooking,
  ),
  setBookingStatus: cmd(
    z.object({ id, action: z.enum(['next', 'no_show', 'cancel']) }),
    (s, d) => res.setBookingStatus(s, d),
  ),
  anonymizeReservations: cmd(z.object({}), (s, _d, ctx) =>
    res.anonymizeReservations(s, ctx),
  ),

  // Solicitudes web (lado restaurante)
  acceptWebRequest: cmd(
    z.object({ requestId: id, tableChoice: z.string().max(400) }),
    web.acceptWebRequest,
  ),
  rejectWebRequest: cmd(
    z.object({ requestId: id, message: optStr }),
    web.rejectWebRequest,
  ),
  proposeWebRequest: cmd(
    z.object({
      requestId: id,
      offerDate: z.string(),
      offerTime: z.string(),
      tableChoice: optStr,
      message: z.string().max(1400),
    }),
    (s, d, ctx) =>
      web.proposeWebRequest(
        s,
        d,
        ctx,
        crypto.randomBytes(24).toString('base64url'),
      ),
  ),
  withdrawOffer: cmd(z.object({ id }), (s, d, ctx) =>
    web.withdrawOffer(s, d.id, ctx),
  ),

  // Ventas en mesa
  openSession: cmd(
    z.object({ tableId: id, covers: numLike, notes: optStr }),
    table.openSession,
  ),
  updateCovers: cmd(
    z.object({ sessionId: id, covers: numLike }),
    table.updateCovers,
  ),
  addDish: cmd(z.object({ sessionId: id, menuId: id }), table.addDish),
  editLine: cmd(
    z.object({ sessionId: id, lineId: id, qty: numLike, giftQty: numLike }),
    (s, d) => table.editLine(s, d),
  ),
  toggleGift: cmd(z.object({ sessionId: id, lineId: id }), (s, d) =>
    table.toggleGift(s, d),
  ),
  removeLine: cmd(z.object({ sessionId: id, lineId: id }), (s, d) =>
    table.removeLine(s, d),
  ),
  closeSession: cmd(
    z.object({
      sessionId: id,
      method: z.enum(['efectivo', 'tarjeta', 'mixto']),
      cash: numLike.optional(),
      card: numLike.optional(),
      docType: z.enum(['ninguno', 'proforma', 'simplificada', 'completa']),
      customerName: optStr,
      customerTaxId: optStr,
      customerAddress: optStr,
      customerEmail: optStr,
      tpvReference: optStr,
    }),
    table.closeSession,
  ),
  setTpvReference: cmd(
    z.object({ sessionId: id, reference: z.string().max(100) }),
    table.setTpvReference,
  ),

  // Gastos
  togglePaid: cmd(z.object({ id }), (s, d, ctx) =>
    exp.togglePaid(s, d.id, ctx),
  ),
} satisfies Record<string, Command<z.ZodType>>

export type CommandName = keyof typeof commands
export type CommandInput<TName extends CommandName> = z.input<
  (typeof commands)[TName]['schema']
>
