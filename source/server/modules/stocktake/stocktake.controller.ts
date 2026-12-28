import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { StocktakeService } from './stocktake.service';

@Controller('api/stocktakes')
export class StocktakeController {
  constructor(private readonly service: StocktakeService) {}

  @Get()
  list() { return this.service.list(); }

  @Get(':id')
  get(@Param('id') id: string) { return this.service.get(id); }

  @Post()
  create(@Body() body: { productIds?: string[]; warehouse?: string; remark?: string; operatorId?: string; reviewerId?: string }, @Req() req: any) {
    const userId = req.userContext?.userId || 'local_admin';
    return this.service.create(body, userId, body.operatorId || userId, body.reviewerId || 'admin');
  }

  @Patch(':id/items/:itemId')
  updateItem(@Param('id') id: string, @Param('itemId') itemId: string, @Body() body: { actualQuantity: number; reason?: string }) {
    return this.service.updateItem(id, itemId, body);
  }

  @Post(':id/items')
  addItem(@Param('id') id: string, @Body() body: { productId: string; actualQuantity?: number; reason?: string }) { return this.service.addItem(id, body); }

  @Post(':id/items/:itemId/remove')
  removeItem(@Param('id') id: string, @Param('itemId') itemId: string) { return this.service.removeItem(id, itemId); }

  @Post(':id/submit')
  submit(@Param('id') id: string) { return this.service.submit(id); }

  @Post(':id/confirm')
  confirm(@Param('id') id: string, @Req() req: any) { return this.service.confirm(id, req.userContext?.userId || 'local_admin'); }

  @Post(':id/approve')
  approve(@Param('id') id: string, @Req() req: any) {
    return this.service.approve(id, req.userContext?.userId || 'local_admin');
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string) { return this.service.cancel(id); }
}
