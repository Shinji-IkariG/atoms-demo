import assert from 'node:assert/strict'
import test from 'node:test'
import { planPreview } from '../shared/intent.ts'

test('a provisional plan contains only bounded display text, never code or authority', () => {
  const minimal = {goal:'预约共享器材', modules:['预约', '归还']}
  assert.deepEqual(planPreview.parse(minimal),minimal)
  for (const extra of [
    {approved:true}, {files:{html:'',css:'',js:''}}, {notes:'internal'}, {questions:[]},
    {goal:''}, {goal:'a'.repeat(181)}, {goal:'\0'}, {modules:[]}, {modules:['a'.repeat(141)]},
    {modules:Array(8).fill('x')}, {modules:['\udc00']},
  ]) assert.equal(planPreview.safeParse({...minimal,...extra}).success,false)
})
