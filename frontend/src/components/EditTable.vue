<template>
  <div>
    <div style="display: flex; gap: 8px; margin-bottom: 10px">
      <el-button size="small" type="primary" plain @click="addRow">＋ 添加一行</el-button>
      <el-input v-if="filterKey" v-model="filterText" :placeholder="'按' + filterLabel + '筛选'" size="small" style="width: 220px" clearable />
      <div style="flex: 1"></div>
      <span style="color: var(--omni-text-2); font-size: 12.5px; align-self: center">{{ rows.length }} 行</span>
    </div>
    <el-table :data="paged" size="small" border style="width: 100%" max-height="620">
      <el-table-column type="index" :index="indexFrom" width="50" />
      <el-table-column
        v-for="c in columns"
        :key="c.key"
        :label="c.label"
        :width="c.width"
        :min-width="c.minWidth || 120"
      >
        <template #default="{ $index }">
          <el-switch v-if="c.type === 'bool'" v-model="paged[$index][c.key]" @change="emit('changed')" />
          <el-input-number v-else-if="c.type === 'number'" v-model="paged[$index][c.key]" :controls="false" style="width: 100%" @change="emit('changed')" />
          <el-input
            v-else-if="c.type === 'textarea'"
            v-model="paged[$index][c.key]"
            type="textarea"
            :rows="2"
            :autosize="{ minRows: 2, maxRows: 6 }"
            @input="emit('changed')"
          />
          <el-input v-else v-model="paged[$index][c.key]" @input="emit('changed')" />
        </template>
      </el-table-column>
      <el-table-column label="操作" width="64" fixed="right">
        <template #default="{ $index }">
          <el-button link type="danger" size="small" @click="delRow($index)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="pageSize > 0 && filtered.length > pageSize" style="margin-top: 10px; display: flex; justify-content: flex-end">
      <el-pagination
        v-model:current-page="page"
        :page-size="pageSize"
        :total="filtered.length"
        layout="prev, pager, next, jumper"
        background
      />
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';

const props = defineProps({
  columns: { type: Array, required: true }, // {key,label,type,width,minWidth}
  rows: { type: Array, required: true },
  filterKey: { type: String, default: '' },
  filterLabel: { type: String, default: '' },
  pageSize: { type: Number, default: 0 }, // 0 = 不分页
  newRow: { type: Function, default: () => ({}) },
});
const emit = defineEmits(['changed']);

const filterText = ref('');
const page = ref(1);

watch(filterText, () => {
  page.value = 1;
});

const filtered = computed(() => {
  if (!props.filterKey || !filterText.value) return props.rows;
  return props.rows.filter((r) => String(r[props.filterKey] || '').includes(filterText.value));
});

const paged = computed(() => {
  if (props.pageSize <= 0) return filtered.value;
  const start = (page.value - 1) * props.pageSize;
  return filtered.value.slice(start, start + props.pageSize);
});

const indexFrom = computed(() => (props.pageSize > 0 ? (page.value - 1) * props.pageSize + 1 : 1));

function addRow() {
  props.rows.push(props.newRow());
  emit('changed');
  if (props.pageSize > 0) {
    page.value = Math.ceil(filtered.value.length / props.pageSize) || 1;
  }
}

function delRow(i) {
  // i 是当前页内的索引，换算回全表索引
  const globalIdx = props.pageSize > 0 ? (page.value - 1) * props.pageSize + i : i;
  const target = filtered.value[globalIdx];
  const realIdx = props.rows.indexOf(target);
  if (realIdx >= 0) props.rows.splice(realIdx, 1);
  emit('changed');
}
</script>
