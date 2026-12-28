# 需求分析
## 需求描述
- **入库单附件管理**：在入库管理流程中，支持为入库单上传、存储和关联附件（如图片、文档），以记录实物凭证
  - 创建/编辑入库单时可上传附件，入库单列表和详情页可查看关联的附件
- **出库单附件管理**：在出库管理流程中，支持为出库单上传、存储和关联附件，确保出库操作可追溯
  - 创建/编辑出库单时可上传附件，出库单列表和详情页可查看关联的附件
- **附件预览与存储**：所有上传的附件需对接永久存储服务，并支持在前端直接预览（如图片查看、文件下载）
  - 使用 OSS 或内置文件服务实现附件永久存储，前端提供附件预览组件
- **货品图片功能增强**：扩展现有货品图片功能，确保与入库出库附件使用统一的技术方案和存储服务
  - 货品图片同样使用永久存储方案，并在所有相关页面提供一致的预览体验

## 页面列表

### 入库管理页 (`/inbound`)
1. 入库单列表表格新增“附件”列，展示附件图标或缩略图数量
2. 入库单创建/编辑弹窗中，增加附件上传区域
3. 支持多文件上传，并实时显示上传进度和文件列表

### 入库单详情页 (`/inbound/:id`)
1. 入库单详情区域增加“附件”展示模块
2. 以网格或列表形式展示所有关联附件
3. 支持点击附件进行预览（图片直接查看，其他文件下载）

### 出库管理页 (`/outbound`)
1. 出库单列表表格新增“附件”列，展示附件图标或缩略图数量
2. 出库单创建/编辑弹窗中，增加附件上传区域
3. 支持多文件上传，并实时显示上传进度和文件列表

### 出库单详情页 (`/outbound/:id`)
1. 出库单详情区域增加“附件”展示模块
2. 以网格或列表形式展示所有关联附件
3. 支持点击附件进行预览（图片直接查看，其他文件下载）

### 货品管理页 (`/products`) 与货品详情页 (`/products/:id`)
1. 增强现有图片上传功能，确保使用统一的永久存储方案
2. 优化图片预览体验，与附件预览保持一致性

# 技术方案
## 技术架构
- 前端框架：React + TypeScript
- 样式方案：Tailwind CSS + shadcn/ui
- 文件上传与存储：使用 `@lark-apaas/client-toolkit/dataloom` 实现前端文件上传至永久存储服务
- 附件预览：使用内置文件预览能力，图片使用 `@client/src/components/ui/image` 组件
- 后端框架：NestJS
- 数据库：PostgreSQL with Drizzle ORM，使用已有的 `fileAttachment` 和 `fileAttachmentArray` 自定义类型存储单文件或多文件附件信息
- 存储方案选择：
  1. **方案一（推荐）**：使用内置 `dataloom` 服务，直接对接平台文件存储，无需额外配置
  2. **方案二**：模拟第三方 OSS 集成，通过 `dataloom` 上传后记录文件元信息，提供统一的预览接口

## 页面路由与导航
### 页面路由
- 无新增路由，在现有页面 (`/inbound`, `/inbound/:id`, `/outbound`, `/outbound/:id`, `/products`, `/products/:id`) 上扩展功能

### 导航设计
- 导航机制：页面路由
- 导航项：无新增，沿用现有导航

## 数据模型
### 数据库设计
#### 入库记录表 (`inbound_record`)
**用途**：存储入库操作记录，扩展以支持关联附件。
**核心字段**（新增）：
- `attachments: fileAttachmentArray` (关联的附件文件信息数组，使用已有的 `fileAttachmentArray` 自定义类型)
**关联关系**：与货品表通过 `product_id` 关联。

#### 出库记录表 (`outbound_record`)
**用途**：存储出库操作记录，扩展以支持关联附件。
**核心字段**（新增）：
- `attachments: fileAttachmentArray` (关联的附件文件信息数组，使用已有的 `fileAttachmentArray` 自定义类型)
**关联关系**：与货品表通过 `product_id` 关联。

#### 货品表 (`product`)
**用途**：存储货品基本信息，已支持图片附件，确保使用统一的存储方案。
**核心字段**（现有，需确认）：
- `image_attachment: fileAttachment` (关联的图片文件信息，使用已有的 `fileAttachment` 自定义类型)

## 业务模型
### 领域模型
- **InboundModel**：扩展现有的入库领域模型，增加附件数组的处理逻辑，包括附件的上传、关联、查询与更新。
- **OutboundModel**：扩展现有的出库领域模型，增加附件数组的处理逻辑，包括附件的上传、关联、查询与更新。
- **ProductModel**：确保现有的货品图片处理逻辑使用统一的永久存储方案。

### API 设计
#### 入库管理页 相关
**页面路径**: `/inbound`
**功能全景**：
| 功能 | 实现方式 | 说明 |
|------|----------|------|
| 创建带附件的入库单 | API | POST /api/inbound-records，请求体支持上传附件文件信息数组 |
| 更新入库单附件 | API | PATCH /api/inbound-records/:id，支持更新附件数组 |
| 获取入库单列表（含附件指示） | API | GET /api/inbound-records，响应包含附件数量信息 |

**需实现的 API**：
- 创建带附件的入库单
- 更新入库单附件
- 获取包含附件信息的入库单列表

**所需 API**:
```typescript
// 创建入库记录（支持附件） [领域模型: InboundModel] [对应页面功能: 新增入库单]
POST /api/inbound-records
Request Body: {
  productId: string;
  quantity: number;
  operator: string;
  attachments?: FileAttachment[]; // 可选，前端通过 dataloom 上传后获得的文件信息数组
}
Response: {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  operator: string;
  attachmentCount: number; // 附件数量
  // ... 其他字段
}

// 更新入库记录信息（支持附件） [领域模型: InboundModel] [对应页面功能: 编辑入库单]
PATCH /api/inbound-records/:id
Request Body: {
  quantity?: number;
  operator?: string;
  attachments?: FileAttachment[] | null; // 可选，用于更新附件数组，传 null 表示清空
}
Response: {
  success: boolean;
  attachmentCount?: number;
}

// 获取入库记录列表（含附件信息） [领域模型: InboundModel] [对应页面功能: 入库单列表展示]
GET /api/inbound-records?productId=xxx&startDate=xxx&endDate=xxx&page=1&limit=20
Response: {
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    operator: string;
    createdAt: string;
    attachmentCount: number; // 附件数量
    // ... 其他字段
  }>;
  total: number;
  page: number;
  pageSize: number;
}
```

#### 入库单详情页 相关
**页面路径**: `/inbound/:id`
**功能全景**：
| 功能 | 实现方式 | 说明 |
|------|----------|------|
| 获取入库单详情（含附件） | API | GET /api/inbound-records/:id，响应包含完整的附件信息数组 |

**需实现的 API**：
- 获取包含完整附件信息的入库单详情

**所需 API**:
```typescript
// 获取入库记录详情（含附件） [领域模型: InboundModel] [对应页面功能: 入库单详情展示]
GET /api/inbound-records/:id
Response: {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  operator: string;
  createdAt: string;
  attachments: FileAttachment[]; // 完整的附件信息数组
  // ... 其他字段
}
```

#### 出库管理页 相关
**页面路径**: `/outbound`
**功能全景**：
| 功能 | 实现方式 | 说明 |
|------|----------|------|
| 创建带附件的出库单 | API | POST /api/outbound-records，请求体支持上传附件文件信息数组 |
| 更新出库单附件 | API | PATCH /api/outbound-records/:id，支持更新附件数组 |
| 获取出库单列表（含附件指示） | API | GET /api/outbound-records，响应包含附件数量信息 |

**需实现的 API**：
- 创建带附件的出库单
- 更新出库单附件
- 获取包含附件信息的出库单列表

**所需 API**:
```typescript
// 创建出库记录（支持附件） [领域模型: OutboundModel] [对应页面功能: 新增出库单]
POST /api/outbound-records
Request Body: {
  productId: string;
  quantity: number;
  operator: string;
  attachments?: FileAttachment[]; // 可选，前端通过 dataloom 上传后获得的文件信息数组
}
Response: {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  operator: string;
  attachmentCount: number; // 附件数量
  // ... 其他字段
}

// 更新出库记录信息（支持附件） [领域模型: OutboundModel] [对应页面功能: 编辑出库单]
PATCH /api/outbound-records/:id
Request Body: {
  quantity?: number;
  operator?: string;
  attachments?: FileAttachment[] | null; // 可选，用于更新附件数组，传 null 表示清空
}
Response: {
  success: boolean;
  attachmentCount?: number;
}

// 获取出库记录列表（含附件信息） [领域模型: OutboundModel] [对应页面功能: 出库单列表展示]
GET /api/outbound-records?productId=xxx&startDate=xxx&endDate=xxx&page=1&limit=20
Response: {
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    quantity: number;
    operator: string;
    createdAt: string;
    attachmentCount: number; // 附件数量
    // ... 其他字段
  }>;
  total: number;
  page: number;
  pageSize: number;
}
```

#### 出库单详情页 相关
**页面路径**: `/outbound/:id`
**功能全景**：
| 功能 | 实现方式 | 说明 |
|------|----------|------|
| 获取出库单详情（含附件） | API | GET /api/outbound-records/:id，响应包含完整的附件信息数组 |

**需实现的 API**：
- 获取包含完整附件信息的出库单详情

**所需 API**:
```typescript
// 获取出库记录详情（含附件） [领域模型: OutboundModel] [对应页面功能: 出库单详情展示]
GET /api/outbound-records/:id
Response: {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  operator: string;
  createdAt: string;
  attachments: FileAttachment[]; // 完整的附件信息数组
  // ... 其他字段
}
```

### 数据流转链路图
```mermaid
graph LR
    subgraph “入库管理页”
        DB1[inbound_record 表] --> M1[InboundModel]
        M1 --> API1[POST /api/inbound-records]
        M1 --> API2[PATCH /api/inbound-records/:id]
        M1 --> API3[GET /api/inbound-records]
        API1 --> P1[入库单创建弹窗]
        API2 --> P2[入库单编辑]
        API3 --> P3[入库单列表]
    end
    
    subgraph “入库单详情页”
        DB1 --> M1
        M1 --> API4[GET /api/inbound-records/:id]
        API4 --> P4[入库单详情页]
    end
    
    subgraph “出库管理页”
        DB2[outbound_record 表] --> M2[OutboundModel]
        M2 --> API5[POST /api/outbound-records]
        M2 --> API6[PATCH /api/outbound-records/:id]
        M2 --> API7[GET /api/outbound-records]
        API5 --> P5[出库单创建弹窗]
        API6 --> P6[出库单编辑]
        API7 --> P7[出库单列表]
    end
    
    subgraph “出库单详情页”
        DB2 --> M2
        M2 --> API8[GET /api/outbound-records/:id]
        API8 --> P8[出库单详情页]
    end
    
    subgraph “货品相关页”
        DB3[product 表] --> M3[ProductModel]
        M3 --> API9[POST /api/products]
        M3 --> API10[PATCH /api/products/:id]
        M3 --> API11[GET /api/products]
        M3 --> API12[GET /api/products/:id]
        API9 --> P9[货品创建弹窗]
        API10 --> P10[货品编辑]
        API11 --> P11[货品列表]
        API12 --> P12[货品详情页]
    end
    
    subgraph “文件存储服务”
        FU[前端 dataloom 上传] --> FS[(永久文件存储)]
        FS --> DB1
        FS --> DB2
        FS --> DB3
    end