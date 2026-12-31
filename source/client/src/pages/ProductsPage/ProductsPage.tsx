import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getDataloom } from '@lark-apaas/client-toolkit/dataloom';
import { getDefaultBucketId } from '@lark-apaas/client-toolkit/tools/storage';
import { uploadToTOS, getTOSConfig, getAttachmentUrlSync } from '@/utils/storage';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Search,
  Plus,
  Package,
  AlertTriangle,
  CheckCircle,
  ArrowRight,
  Upload,
  X,
  Image as ImageIcon,
  FileUp,
  Download,
  RefreshCw,
  Settings,
  Calendar,
  ArrowUpDown,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FileAttachment } from '@shared/api.interface';
import { getProducts, createProduct, createInbound, createOutbound, quickOutbound, getWarehouses, getProductWarehouseStock, deleteProduct, deleteProducts } from '@/api';
import type { Product, Warehouse } from '@shared/api.interface';
import { useLocalUserProfile } from '@/hooks/useLocalUserProfile';
import { downloadProductTemplate, parseProductExcelFile, ProductImportItem } from '@/utils/excel-import';
import { logger } from '@lark-apaas/client-toolkit/logger';
import * as XLSX from 'xlsx-js-style';
import { inventoryColumns, type AssetLedger } from '@shared/api.interface';
import { AssetLedgerFields } from '@/components/AssetLedgerFields';
import { Image } from '@client/src/components/ui/image';

function highlightMatch(value: string, query: string): React.ReactNode {
  const needle = query.trim();
  if (!needle) return value;
  const source = value.toLocaleLowerCase();
  const target = needle.toLocaleLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let match = source.indexOf(target, cursor);
  while (match >= 0) {
    if (match > cursor) parts.push(value.slice(cursor, match));
    parts.push(<mark key={`${match}-${parts.length}`} className="rounded-sm bg-yellow-200 px-0.5 text-yellow-950">{value.slice(match, match + needle.length)}</mark>);
    cursor = match + needle.length;
    match = source.indexOf(target, cursor);
  }
  if (cursor < value.length) parts.push(value.slice(cursor));
  return parts;
}

const ProductsPage: React.FC = () => {
  const navigate = useNavigate();
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'transferred' | 'shipped' | 'received'>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [quickOutboundIds, setQuickOutboundIds] = useState<string[]>([]);
  const quickOutboundKeys = React.useRef(new Map<string, string>());

  // 权限检查
  const currentUser = useLocalUserProfile();
  const isAdmin = currentUser.roles.includes('role_admin');

  // 排序状态 - 默认使用服务端排序
  const [sortField, setSortField] = useState<'currentStock' | null>(null);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Dialog states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Form states
  const [assetLedger,setAssetLedger] = useState<AssetLedger>({});
  const [newProduct, setNewProduct] = useState({
    name: '',
    code: '',
    
    safetyStock: '',

    category: '',
    quantity: '',
    operator: '',
  });
  const [imageAttachment, setImageAttachment] = useState<FileAttachment | null>(null);

  // 删除确认对话框状态
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [isBatchDeleteDialogOpen, setIsBatchDeleteDialogOpen] = useState(false);

  // 批量导入状态
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importData, setImportData] = useState<ProductImportItem[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string>('');
  const [importOperator, setImportOperator] = useState('');

  // 批量导入失败明细
  const [importFailedItems, setImportFailedItems] = useState<
    { rowIndex: number; code: string; name: string; error: string }[]
  >([]);

  // 加载货品列表（参数变化时自动触发）
  const latestListRequest = React.useRef(0);
  const loadProducts = async () => {
    const request = ++latestListRequest.current;
    try {
      setLoading(true);
      const res = await getProducts({
        page,
        pageSize,
        keyword: debouncedKeyword || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        warehouse: warehouseFilter === 'all' ? undefined : warehouseFilter,
        sortField: sortField || undefined,
        sortOrder: sortOrder || undefined,
      });
      if (request !== latestListRequest.current) return;
      setProducts(res.items);
      setTotal(res.total);
    } catch (error) {
      if (request !== latestListRequest.current) return;
      setProducts([]);
      setTotal(0);
      toast.error('加载货品列表失败');
    } finally {
      if (request === latestListRequest.current) setLoading(false);
    }
  };

  const handleQuickOutbound = async (item: Product) => {
    const currentStock = Number(item.currentStock || 0);
    const deviceStatus = String(item.assetLedger?.[inventoryColumns[12]] || '').trim();
    if (['领用', '调拨'].includes(deviceStatus)) {
      toast.error(`设备状态为“${deviceStatus}”，不能再次出库。`);
      return;
    }
    if (currentStock < 1 || quickOutboundIds.includes(item.id)) return;
    const idempotencyKey = quickOutboundKeys.current.get(item.id) || window.crypto.randomUUID();
    quickOutboundKeys.current.set(item.id, idempotencyKey);
    setQuickOutboundIds(current => current.includes(item.id) ? current : [...current, item.id]);
    try {
      await quickOutbound(item.id, idempotencyKey);
      quickOutboundKeys.current.delete(item.id);
      toast.success('快速出库已登记，领用人和部门稍后补全。');
      await loadProducts();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '快速出库失败，请重试。');
    } finally {
      setQuickOutboundIds(current => current.filter(id => id !== item.id));
    }
  };

  // 搜索关键词 300ms 防抖
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(searchKeyword);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchKeyword]);

  // 加载仓库列表
  const loadWarehouses = async () => {
    try {
      const res = await getWarehouses({ page: 1, pageSize: 100 });
      setWarehouses(res.items);
    } catch (error) {
      logger.error('加载仓库列表失败', error);
    }
  };

  // 监听分页/筛选/排序参数变化，统一触发货品列表加载
  useEffect(() => {
    loadProducts();
  }, [page, pageSize, debouncedKeyword, statusFilter, warehouseFilter, sortField, sortOrder]);

  useEffect(() => {
    loadWarehouses();
  }, []);

  // 切换排序
  const handleSort = (field: 'currentStock') => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
    // 切换排序时重置到第一页
    setPage(1);
  };

  // Image upload handler
  const handleImageUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('请上传图片文件');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('图片大小不能超过5MB');
      return;
    }

    setUploading(true);

    try {
      const tosConfig = await getTOSConfig();
      const useTOS = tosConfig?.enabled;

      if (useTOS) {
        if (!tosConfig.endpoint || !tosConfig.accessKeyId || !tosConfig.accessKeySecret || !tosConfig.bucketName) {
          toast.error('附件存储服务配置不完整，请联系管理员');
          setUploading(false);
          return;
        }
        const result = await uploadToTOS(tosConfig, file);
        setImageAttachment({
          bucket_id: result.bucket_id,
          file_path: result.file_path,
          download_url: result.download_url,
        });
        toast.success('图片上传成功');
      } else {
        const dataloom = await getDataloom();
        const bucketId = getDefaultBucketId();
        const { data, error } = await dataloom
          .storage
          .from(bucketId)
          .uploadFile(file);

        if (error || !data || !data.file_path) {
          toast.error('图片上传失败');
          setUploading(false);
          return;
        }

        setImageAttachment({
          bucket_id: data.bucket_id,
          file_path: data.file_path,
          download_url: data.download_url,
        });
        toast.success('图片上传成功');
      }
    } catch (error) {
      toast.error('图片上传失败');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }, []);

  const handleRemoveImage = useCallback(() => {
    setImageAttachment(null);
  }, []);

  const handleAddProduct = async () => {
    const initialQuantity = assetLedger?.[inventoryColumns[2]]?.trim() || '';
    const deviceStatus = assetLedger?.[inventoryColumns[12]]?.trim();
    if (newProduct.safetyStock === '' || isNaN(Number(newProduct.safetyStock)) || Number(newProduct.safetyStock) < 0 || initialQuantity === '' || !Number.isInteger(Number(initialQuantity)) || Number(initialQuantity) < 0 || !newProduct.operator.trim()) {
      toast.error('请填写完整信息');
      return;
    }

    try {
      const createdProduct = await createProduct({
        name: assetLedger?.[inventoryColumns[5]]?.trim() || '0',
        assetLedger,
        code: assetLedger?.[inventoryColumns[6]]?.trim() || '0',
        safetyStock: parseInt(newProduct.safetyStock),
        // 库存由后续流水统一增加，避免创建货品时重复计算库存
        currentStock: 0,
        imageAttachment: imageAttachment || undefined,
        category: assetLedger?.[inventoryColumns[4]]?.trim() || undefined,
      });

      const warehouseArea = assetLedger?.[inventoryColumns[0]]?.trim();
      if (parseInt(initialQuantity) > 0 && warehouseArea) {
        await createInbound({
          items: [{
            productId: createdProduct.id,
            productName: createdProduct.name,
            quantity: parseInt(initialQuantity),
            returnerName: assetLedger?.[inventoryColumns[14]]?.trim() || undefined,
            returnerDepartment: assetLedger?.[inventoryColumns[13]]?.trim() || undefined,
            originalHolderName: assetLedger?.[inventoryColumns[14]]?.trim() || undefined,
            originalHolderDepartment: assetLedger?.[inventoryColumns[13]]?.trim() || undefined,
          }],
          operator: newProduct.operator.trim(),
          warehouse: warehouseArea,
          remark: deviceStatus === '归还'
            ? '货品管理单条导入：设备状态为归还，自动生成归还入库记录'
            : '新增货品自动生成的初始入库记录',
          inType: deviceStatus === '归还' ? 'return' : 'purchase',
        });
      }

      setAssetLedger({});
      toast.success('货品添加成功');
      setIsAddModalOpen(false);
      setNewProduct({ name: '', code: '', safetyStock: '', category: '', quantity: '', operator: '' });
      setImageAttachment(null);
      loadProducts();
    } catch (error: any) {
      const errorMessage = error.response?.data?.error?.message || error.response?.data?.message || '添加货品失败';
      toast.error(errorMessage);
    }
  };

  // 删除商品
  const handleDeleteProduct = async () => {
    if (!productToDelete) return;
    try {
      setIsDeleting(true);
      await deleteProduct(productToDelete.id);
      toast.success(`商品「${productToDelete.name}」已删除`);
      setIsDeleteDialogOpen(false);
      setProductToDelete(null);
      loadProducts();
    } catch (error) {
      toast.error('删除商品失败');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedProductIds.length === 0) return;
    try {
      setIsDeleting(true);
      const result = await deleteProducts(selectedProductIds);
      if (result.failed.length) {
        toast.error(`无法删除 ${result.failed.length} 个货品：${result.failed.map(item => item.reason).join('；')}`);
        return;
      }
      toast.success(`已删除 ${result.deleted.length} 个货品`);
      setSelectedProductIds([]);
      setIsBatchDeleteDialogOpen(false);
      loadProducts();
    } catch { toast.error('批量删除货品失败'); }
    finally { setIsDeleting(false); }
  };

  // 简单并发控制工具（每次最多 limit 个并发）
  const asyncLimit = async <T,>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> => {
    let index = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (index < items.length) {
        const currentIndex = index++;
        await worker(items[currentIndex]);
      }
    });
    await Promise.all(workers);
  };

  // 导出库存数据
  const handleExportInventory = async () => {
    try {
      setLoading(true);

      // 获取全部产品（不分页）
      const allProductsRes = await getProducts({
        page: 1,
        pageSize: 10000,
        keyword: debouncedKeyword || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
        warehouse: warehouseFilter === 'all' ? undefined : warehouseFilter,
      });
      const allProducts = allProductsRes.items;

      // 获取当前筛选的仓库名称
      const selectedWarehouse = warehouseFilter !== 'all'
        ? warehouses.find(w => w.id === warehouseFilter)?.name
        : null;

      const rows: (string | number)[][] = [];
      function addRow(p: Product, warehouse: string, quantity: number) {
        const fields: AssetLedger = {
          '库房区域': warehouse, '资产类别': p.category || '', '资产型号': p.name,
          ...p.assetLedger,
        };
        rows.push(inventoryColumns.map(key => key === '数量' ? quantity : fields[key] || ''));
      }
      await asyncLimit(allProducts, 5, async p => {
        if (selectedWarehouse || p.assetLedger?.['库房区域']) {
          addRow(p, selectedWarehouse || '', p.currentStock);
          return;
        }
        const stock = await getProductWarehouseStock(p.id);
        if (!stock.warehouses.length) addRow(p, '', p.currentStock);
        for (const w of stock.warehouses) addRow(p, w.warehouseName, w.currentStock);
      });
      rows.sort((a,b)=>String(b[9]).localeCompare(String(a[9])) || String(a[5]).localeCompare(String(b[5])));
      const sheet = XLSX.utils.aoa_to_sheet([[...inventoryColumns], ...rows]);
      sheet['!autofilter'] = {ref:sheet['!ref']!};
      sheet['!cols'] = [20,15,10,15,25,48,20,28,20,18,18,18,18,23,23,18,20].map(wch=>({wch}));
      sheet['!rows'] = [{hpt:28}];
      inventoryColumns.forEach((_,i)=>{
        sheet[XLSX.utils.encode_cell({r:0,c:i})].s = {font:{bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'4B70A2'}},alignment:{horizontal:'center',vertical:'center'}};
      });
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook,sheet,'库存数据');
      XLSX.writeFile(workbook,`库存数据_${new Date().toISOString().slice(0,10)}.xlsx`);
      toast.success('库存数据导出成功');
    } catch (error) {
      logger.error('导出库存数据失败', error);
      toast.error('导出库存数据失败');
    } finally {
      setLoading(false);
    }
  };

  const getImageUrl = (attachment: FileAttachment | null) => {
    if (!attachment) return null;
    return getAttachmentUrlSync(attachment);
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
           <h1 className="text-xl sm:text-2xl font-bold text-foreground">货品管理</h1>
           <p className="text-xs sm:text-sm text-muted-foreground mt-1 hidden sm:block">管理货品基础信息，商品编码唯一，与库存安全线</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {isAdmin && selectedProductIds.length > 0 && <>
            <span className="flex items-center text-sm text-muted-foreground">已选择 {selectedProductIds.length} 个</span>
            <Button variant="destructive" onClick={() => setIsBatchDeleteDialogOpen(true)}><Trash2 className="w-4 h-4 mr-2" />批量删除</Button>
            <Button variant="outline" onClick={() => setSelectedProductIds([])}>取消选择</Button>
          </>}
          <Button variant="outline" onClick={() => setIsImportModalOpen(true)}>
            <FileUp className="w-4 h-4 mr-2" />
            批量导入
          </Button>
          <Button variant="outline" onClick={handleExportInventory} disabled={loading}>
            <Download className="w-4 h-4 mr-2" />
            导出库存数据
          </Button>
          <Button onClick={() => setIsAddModalOpen(true)} className="bg-primary text-primary-foreground">
            <Plus className="w-4 h-4 mr-2" />
            新增货品
          </Button>
        </div>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="搜索货品名称或编码..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={warehouseFilter} onValueChange={setWarehouseFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="选择仓库" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部仓库</SelectItem>
                {warehouses?.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-2 flex-wrap">
              <Button
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                onClick={() => { setPage(1); setStatusFilter('all'); }}
                className={statusFilter === 'all' ? 'bg-primary text-primary-foreground' : ''}
              >
                全部
              </Button>
              <Button
                variant={statusFilter === 'transferred' ? 'default' : 'outline'}
                onClick={() => { setPage(1); setStatusFilter('transferred'); }}
                className={statusFilter === 'transferred' ? 'bg-primary text-primary-foreground' : ''}
              >调拨</Button>
              <Button
                variant={statusFilter === 'shipped' ? 'default' : 'outline'}
                onClick={() => { setPage(1); setStatusFilter('shipped'); }}
                className={statusFilter === 'shipped' ? 'bg-primary text-primary-foreground' : ''}
              >
                已出库
              </Button>
              <Button
                variant={statusFilter === 'received' ? 'default' : 'outline'}
                onClick={() => { setPage(1); setStatusFilter('received'); }}
                className={statusFilter === 'received' ? 'bg-primary text-primary-foreground' : ''}
              >
                已入库
              </Button>
              
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="min-w-[1800px] w-full text-sm">
              <thead className="sticky top-0 bg-muted/90">
                <tr>{isAdmin && <th className="border-b px-3 py-3"><input type="checkbox" aria-label="全选当前页" checked={products.length > 0 && products.every(p => selectedProductIds.includes(p.id))} onChange={(e) => setSelectedProductIds(e.target.checked ? [...new Set([...selectedProductIds, ...products.map(p => p.id)])] : selectedProductIds.filter(id => !products.some(p => p.id === id)))} /></th>}<th className="border-b px-3 py-3 text-left font-medium">快速出库</th>{inventoryColumns.map((column) => <th key={column} className="border-b px-3 py-3 text-left font-medium">{column}</th>)}<th className="border-b px-3 py-3 text-right">{'\u64cd\u4f5c'}</th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? <tr><td colSpan={inventoryColumns.length + (isAdmin ? 3 : 2)} className="py-8 text-center text-muted-foreground">{'\u52a0\u8f7d\u4e2d...'} </td></tr> : products.length === 0 ? <tr><td colSpan={inventoryColumns.length + (isAdmin ? 3 : 2)} className="py-8 text-center text-muted-foreground">{'\u6682\u65e0\u8d27\u54c1\u6570\u636e'}</td></tr> : products.map((product) => (
                  <tr key={product.id} className="hover:bg-muted/40">
                    {isAdmin && <td className="px-3 py-3"><input type="checkbox" aria-label={`选择${product.name}`} checked={selectedProductIds.includes(product.id)} onChange={(e) => setSelectedProductIds(e.target.checked ? [...selectedProductIds, product.id] : selectedProductIds.filter(id => id !== product.id))} /></td>}
                    <td className="whitespace-nowrap px-3 py-3"><Button size="sm" variant="outline" className="border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 hover:bg-blue-100 hover:text-blue-800 disabled:border-muted disabled:bg-muted disabled:text-muted-foreground" disabled={Number(product.currentStock || 0) < 1 || ['领用', '调拨'].includes(String(product.assetLedger?.[inventoryColumns[12]] || '').trim()) || quickOutboundIds.includes(product.id)} onClick={() => void handleQuickOutbound(product)}>{quickOutboundIds.includes(product.id) ? '登记中…' : '出库'}</Button></td>
                    {inventoryColumns.map((column) => { const value = column === '\u6570\u91cf' ? String(product.currentStock ?? 0) : product.assetLedger?.[column] || ''; return <td key={column} className="max-w-[280px] whitespace-nowrap px-3 py-3" title={value}>{column === inventoryColumns[7] ? highlightMatch(value, debouncedKeyword) : value}</td>; })}
                    <td className="whitespace-nowrap px-3 py-3 text-right"><Button variant="ghost" size="sm" onClick={() => navigate(`/products/${product.id}`)}>{'\u8be6\u60c5'}<ArrowRight className="ml-1 h-4 w-4" /></Button>{isAdmin && <Button variant="ghost" size="sm" onClick={() => { setProductToDelete(product); setIsDeleteDialogOpen(true); }} className="text-destructive"><Trash2 className="h-4 w-4" /></Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination */}
            {total > 0 && (
              <div className="flex items-center justify-between mt-4 pt-4 border-t">
                <div className="flex items-center gap-4">
                  <span className="text-sm text-muted-foreground">
                    共 {total} 条记录
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">每页</span>
                    <Select
                      value={pageSize.toString()}
                      onValueChange={(value) => {
                        setPageSize(Number(value));
                        setPage(1);
                      }}
                    >
                      <SelectTrigger className="w-[70px] h-8">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="20">20</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                        <SelectItem value="100">100</SelectItem>
                        <SelectItem value="200">200</SelectItem>
                        <SelectItem value="500">500</SelectItem>
                      </SelectContent>
                    </Select>
                    <span className="text-sm text-muted-foreground">条</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage(p => p - 1)}
                  >
                    上一页
                  </Button>
                  <span className="flex items-center px-2 text-sm text-muted-foreground">
                    第 {page} 页
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page * pageSize >= total}
                    onClick={() => setPage(p => p + 1)}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

       {/* 批量导入失败明细弹窗 */}
       <Dialog open={importFailedItems.length > 0} onOpenChange={(open) => {
         if (!open) {
           setImportFailedItems([]);
           setIsImportModalOpen(false);
           setImportFile(null);
           setImportData([]);
           loadProducts();
         }
       }}>
         <DialogContent className="sm:max-w-lg max-w-[calc(100vw-2rem)]">
           <DialogHeader>
             <DialogTitle>导入结果 - 部分失败</DialogTitle>
           </DialogHeader>
           <div className="py-4">
             <p className="text-sm text-muted-foreground mb-3">
               共 {importFailedItems.length} 条数据导入失败，请检查后重新导入。
             </p>
             <div className="max-h-80 overflow-auto border rounded-lg">
               <table className="w-full text-sm">
                 <thead className="bg-muted sticky top-0">
                   <tr>
                     <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">行号</th>
                     <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">商品编码</th>
                     <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">商品名称</th>
                     <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">失败原因</th>
                   </tr>
                 </thead>
                 <tbody>
                   {importFailedItems.map((item, idx) => (
                     <tr key={idx} className="border-t">
                       <td className="px-3 py-2 font-mono text-xs">{item.rowIndex}</td>
                       <td className="px-3 py-2 font-mono text-xs">{item.code}</td>
                       <td className="px-3 py-2">{item.name}</td>
                       <td className="px-3 py-2 text-destructive text-xs">{item.error}</td>
                     </tr>
                   ))}
                 </tbody>
               </table>
             </div>
           </div>
           <DialogFooter>
             <Button onClick={() => {
               setImportFailedItems([]);
               setIsImportModalOpen(false);
               setImportFile(null);
               setImportData([]);
               loadProducts();
             }} className="bg-primary text-primary-foreground">
               知道了
             </Button>
           </DialogFooter>
         </DialogContent>
       </Dialog>

       {/* 批量导入弹窗 */}
       <Dialog open={isImportModalOpen} onOpenChange={setIsImportModalOpen}>
         <DialogContent className="sm:max-w-lg max-w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>批量导入产品</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
              <Download className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">请先下载模板，按格式填写后上传</span>
              <Button variant="link" size="sm" onClick={downloadProductTemplate} className="ml-auto">
                下载模板
              </Button>
            </div>

            <div className="space-y-2">
              <Label>选择Excel文件</Label>
              <div className="flex items-center gap-4">
                <label className={cn(
                  "flex-1 flex flex-col items-center justify-center h-32 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-primary hover:bg-primary/5 transition-colors",
                  importLoading && "opacity-50 cursor-not-allowed"
                )}>
                  <FileUp className="w-8 h-8 text-muted-foreground mb-2" />
                  <span className="text-sm text-muted-foreground">
                    {importFile ? importFile.name : '点击上传Excel文件'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;

                      setImportFile(file);
                      setImportLoading(true);
                      setImportError('');

                      const result = await parseProductExcelFile(file);
                      if (result.error) {
                        setImportError(result.error);
                        setImportData([]);
                      } else {
                        setImportData(result.data);
                        toast.success(`成功解析 ${result.data.length} 条数据`);
                      }
                      setImportLoading(false);
                    }}
                    disabled={importLoading}
                  />
                </label>
              </div>
              {importError && (
                <p className="text-sm text-destructive">{importError}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>经办人 <span className="text-destructive">*</span></Label>
              <Input value={importOperator} onChange={(e) => setImportOperator(e.target.value)} placeholder="请输入经办人" />
            </div>
            {importData.length > 0 && (
              <div className="space-y-2">
                <Label>预览数据（共 {importData.length} 条）</Label>
                <div className="max-h-48 overflow-auto border rounded-lg">
                  <table className="w-full text-sm">
                    <thead className="bg-muted sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">{'\u8d44\u4ea7\u578b\u53f7'}</th>
                        <th className="px-3 py-2 text-left">{'\u8d44\u4ea7\u7f16\u53f7\uff08\u7a7a\u503c\u4f7f\u7528\u7cfb\u7edf\u5185\u90e8\u7f16\u7801\uff09'}</th>
                        <th className="px-3 py-2 text-right">{'\u6570\u91cf'}</th>
                        <th className="px-3 py-2 text-left">{'\u8d44\u4ea7\u7c7b\u522b'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importData.map((item, index) => (
                        <tr key={index} className="border-t">
                          <td className="px-3 py-2">{item.name}</td>
                          <td className="px-3 py-2 font-mono">{item.code}</td>
                          <td className="px-3 py-2 text-right">{item.currentStock}</td>
                          <td className="px-3 py-2">{item.category || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setIsImportModalOpen(false);
              setImportFile(null);
              setImportData([]);
              setImportError('');
            }}>
              取消
            </Button>
             <Button
               onClick={async () => {
                 if (importData.length === 0) {
                   toast.error('请先上传有效的Excel文件');
                   return;
                 }
                 if (!importOperator.trim()) {
                   toast.error('请输入经办人');
                   return;
                 }

                 setImportLoading(true);
                 let successCount = 0;
                 const failed: { rowIndex: number; code: string; name: string; error: string }[] = [];

                 for (let i = 0; i < importData.length; i++) {
                   const item = importData[i];
                    const warehouseArea = item.assetLedger?.[inventoryColumns[0]]?.trim();
                    const deviceStatus = item.assetLedger?.[inventoryColumns[12]]?.trim();
                    const recipientDepartment = item.assetLedger?.[inventoryColumns[13]]?.trim();
                    const recipientName = item.assetLedger?.[inventoryColumns[14]]?.trim();
                    let createdProduct: Product | null = null;
                   try {
                      const initialStock = item.currentStock > 0 && deviceStatus === '领用' ? item.currentStock : 0;
                      createdProduct = await createProduct({
                       name: item.name,
                       code: item.code,
                       // 初始库存由下面自动生成的入库/出库记录计算，避免重复计入
                        currentStock: initialStock,
                       safetyStock: 0,
                       category: item.category || undefined,
                       assetLedger: item.assetLedger,
                     });
                     if (item.currentStock > 0 && warehouseArea) {
                       if (deviceStatus === '领用') {
                         await createOutbound({
                           items: [{
                             productId: createdProduct.id,
                             productName: createdProduct.name,
                             quantity: item.currentStock,
                             assetLedger: {
                               ...item.assetLedger,
                               [inventoryColumns[8]]: '领用出库',
                               [inventoryColumns[10]]: item.assetLedger?.[inventoryColumns[10]] || new Date().toISOString().slice(0, 10).replaceAll('-', ''),
                               [inventoryColumns[13]]: recipientDepartment || '',
                               [inventoryColumns[14]]: recipientName || '',
                             },
                           }],
                           operator: importOperator.trim(),
                           warehouse: warehouseArea,
                           outType: 'requisition',
                           remark: '货品管理批量导入：设备状态为领用，自动生成领用出库记录',
                         });
                       } else {
                         await createInbound({
                           items: [{
                             productId: createdProduct.id,
                             productName: createdProduct.name,
                             quantity: item.currentStock,
                             assetData: item.assetLedger,
                             returnerName: recipientName || undefined,
                             returnerDepartment: recipientDepartment || undefined,
                             originalHolderName: recipientName || undefined,
                             originalHolderDepartment: recipientDepartment || undefined,
                           }],
                           operator: importOperator.trim(),
                           warehouse: warehouseArea,
                           remark: deviceStatus === '归还'
                             ? '货品管理批量导入：设备状态为归还，自动生成归还入库记录'
                             : '货品管理批量导入自动生成的初始入库记录',
                           inType: deviceStatus === '归还' ? 'return' : 'purchase',
                         });
                       }
                     }
                     successCount++;
                   } catch (error: any) {
                      if (createdProduct) {
                        try {
                          await deleteProduct(createdProduct.id);
                        } catch (rollbackError) {
                          logger.error(`导入失败回滚货品失败: ${item.name}`, rollbackError);
                        }
                      }
                     const errorMessage = error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || '未知错误';
                     logger.error(`导入失败: ${item.name}`, error);
                     failed.push({
                       rowIndex: i + 2, // 第1行是表头，数据从第2行开始
                       code: item.code,
                       name: item.name,
                       error: errorMessage,
                     });
                   }
                 }

                 setImportLoading(false);
                 if (successCount > 0) {
                   toast.success(`成功导入 ${successCount} 个产品`);
                 }
                 if (failed.length > 0) {
                   setImportFailedItems(failed);
                 } else {
                   setIsImportModalOpen(false);
                   setImportFile(null);
                   setImportData([]);
                   loadProducts();
                 }
               }}
              disabled={importLoading || importData.length === 0 || !importOperator.trim()}
              className="bg-primary text-primary-foreground"
            >
              {importLoading ? '导入中...' : `确认导入 (${importData.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isBatchDeleteDialogOpen} onOpenChange={setIsBatchDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>确认批量删除</DialogTitle></DialogHeader>
          <div className="py-4 text-sm">
            <p>确定删除已选择的 {selectedProductIds.length} 个货品吗？</p>
            <p className="mt-2 text-destructive">存在库存或出入库记录的货品将无法删除，此操作不可恢复。</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBatchDeleteDialogOpen(false)} disabled={isDeleting}>取消</Button>
            <Button variant="destructive" onClick={handleBatchDelete} disabled={isDeleting}>{isDeleting ? '删除中...' : '确认删除'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>新增货品</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Image Upload */}
            <div className="space-y-2">
              <Label>货品图片（可选）</Label>
              <div className="flex items-center gap-4">
                {imageAttachment ? (
                  <div className="relative">
                    <Image
                      src={getImageUrl(imageAttachment) || ''}
                      alt="Preview"
                      className="w-20 h-20 rounded-lg object-cover border"
                    />
                    <button
                      onClick={handleRemoveImage}
                      className="absolute -top-2 -right-2 w-5 h-5 bg-destructive text-white rounded-full flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <label className={cn(
                    "flex flex-col items-center justify-center w-20 h-20 border-2 border-dashed border-border rounded-lg cursor-pointer hover:border-primary hover:bg-primary/5 transition-colors",
                    uploading && "opacity-50 cursor-not-allowed"
                  )}>
                    <ImageIcon className="w-5 h-5 text-muted-foreground mb-1" />
                    <span className="text-xs text-muted-foreground">{uploading ? '上传中...' : '上传'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleImageUpload}
                      disabled={uploading}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="hidden" htmlFor="name">货品名称 <span className="text-destructive">*</span></Label>
              <Input
                id="name"
                className="hidden"
                placeholder="请输入货品名称"
                value={newProduct.name}
                onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="hidden" htmlFor="code">货品编码 <span className="text-destructive">*</span></Label>
              <Input
                id="code"
                className="hidden"
                placeholder="如：SKU-2024-001"
                value={newProduct.code}
                onChange={(e) => setNewProduct({ ...newProduct, code: e.target.value })}
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="safetyStock">安全库存线 <span className="text-destructive">*</span></Label>
              <Input
                id="safetyStock"
                type="number"
                placeholder="低于此数量将触发预警"
                value={newProduct.safetyStock}
                onChange={(e) => setNewProduct({ ...newProduct, safetyStock: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="hidden" htmlFor="category">分类（可选）</Label>
              <Input
                id="category"
                className="hidden"
                placeholder="如：电子产品、服装等"
                value={newProduct.category}
                onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label className="hidden" htmlFor="quantity">数量 <span className="text-destructive">*</span></Label>
              <Input className="hidden" id="quantity" type="number" min="0" step="1" placeholder="初始库存数量" value={newProduct.quantity} onChange={(e) => setNewProduct({ ...newProduct, quantity: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="operator">经办人 <span className="text-destructive">*</span></Label>
              <Input id="operator" placeholder="请输入经办人" value={newProduct.operator} onChange={(e) => setNewProduct({ ...newProduct, operator: e.target.value })} />
            </div>
            <AssetLedgerFields value={assetLedger} onChange={setAssetLedger} products={products}/>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddModalOpen(false)}>取消</Button>
            <Button onClick={handleAddProduct} className="bg-primary text-primary-foreground">确认添加</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* 删除确认对话框 */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md max-w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">
              确定要删除商品「<span className="font-medium text-foreground">{productToDelete?.name}</span>」吗？
            </p>
            <p className="text-sm text-destructive mt-2">
              此操作不可恢复，删除后将同时清除该商品的所有库存记录。
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)} disabled={isDeleting}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteProduct}
              disabled={isDeleting}
            >
              {isDeleting ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ProductsPage;
