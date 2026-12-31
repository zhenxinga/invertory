import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { CanRole, NeedLogin } from '../../auth/local-auth.decorators';
import { StocktakeService } from './stocktake.service';

@Controller('api/stocktakes')
@NeedLogin()
export class StocktakeController {
  constructor(private readonly service: StocktakeService) {}

  @CanRole(['role_operator', 'role_admin'])
  @Get()
  list() { return this.service.list(); }

  @CanRole(['role_operator', 'role_admin'])
  @Get(':id')
  get(@Param('id') id: string) { return this.service.get(id); }

  @Post()
  @CanRole(['role_operator', 'role_admin'])
  create(@Body() body: { productIds?: string[]; warehouse?: string; remark?: string }, @Req() req: any) {
    const userId = req.userContext?.userId || 'local_admin';
    return this.service.create(body, userId, userId, null);
  }

  @Patch(':id/items/:itemId')
  @CanRole(['role_operator', 'role_admin'])
  updateItem(@Param('id') id: string, @Param('itemId') itemId: string, @Body() body: { actualQuantity: number; reason?: string }) {
    return this.service.updateItem(id, itemId, body);
  }

  @Post(':id/items')
  @CanRole(['role_operator', 'role_admin'])
  addItem(@Param('id') id: string, @Body() body: { productId: string; actualQuantity?: number; reason?: string }) { return this.service.addItem(id, body); }

  @Post(':id/items/:itemId/remove')
  @CanRole(['role_operator', 'role_admin'])
  removeItem(@Param('id') id: string, @Param('itemId') itemId: string) { return this.service.removeItem(id, itemId); }

  @Post(':id/submit')
  @CanRole(['role_operator', 'role_admin'])
  submit(@Param('id') id: string) { return this.service.submit(id); }

  @Post(':id/confirm')
  @CanRole(['role_operator', 'role_admin'])
  confirm(@Param('id') id: string, @Req() req: any) { return this.service.confirm(id, req.userContext?.userId || 'local_admin'); }

  @Post(':id/approve')
  @CanRole(['role_operator', 'role_admin'])
  approve(@Param('id') id: string, @Req() req: any) {
    return this.service.approve(id, req.userContext?.userId || 'local_admin');
  }

  @Post(':id/cancel')
  @CanRole(['role_operator', 'role_admin'])
  cancel(@Param('id') id: string) { return this.service.cancel(id); }
}
