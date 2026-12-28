import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { NeedLogin, CanRole } from '@lark-apaas/fullstack-nestjs-core';
import type { Request } from 'express';
import { ProductService } from './product.service';
import type {
  CreateProductRequest,
  UpdateProductRequest,
  ProductListParams,
  ProductWarehouseStockResponse,
} from '@shared/api.interface';

@Controller('api/products')
export class ProductController {
  constructor(
    private readonly productService: ProductService,
  ) {}

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post()
  async create(
    @Req() req: Request,
    @Body() data: CreateProductRequest,
  ) {
    const { userId } = req.userContext;
    return this.productService.create(data, userId);
  }

  @NeedLogin()
  @Get()
  async findAll(
    @Req() req: Request,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('pageSize', new DefaultValuePipe(20), ParseIntPipe) pageSize: number,
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
    @Query('warehouse') warehouse?: string,
    @Query('sortField') sortField?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    const params: ProductListParams = {
      page,
      pageSize,
      keyword,
      status: status as ProductListParams['status'],
      warehouse,
      sortField: sortField as 'currentStock' | undefined,
      sortOrder: sortOrder as 'asc' | 'desc' | undefined,
    };
    return this.productService.findAll(params);
  }

  @NeedLogin()
  @Get(':id')
  async findOne(
    @Param('id') id: string,
  ) {
    return this.productService.findOne(id);
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() data: UpdateProductRequest,
    @Req() req: Request,
  ) {
    const { userId } = req.userContext;
    return this.productService.update(id, data, userId);
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Post('batch-delete')
  async batchRemove(@Body() data: { ids: string[] }) {
    return this.productService.removeBatch(data.ids);
  }

  @CanRole(['role_admin'])
  @NeedLogin()
  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.productService.remove(id);
    return { success: true };
  }

  @NeedLogin()
  @Get(':id/warehouse-stock')
  async getWarehouseStock(
    @Param('id') id: string,
  ): Promise<ProductWarehouseStockResponse> {
    return this.productService.getWarehouseStock(id);
  }
}
