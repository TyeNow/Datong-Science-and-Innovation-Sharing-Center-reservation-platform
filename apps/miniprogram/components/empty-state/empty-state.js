Component({
  properties: {
    text: { type: String, value: '暂无数据' },
    /** 有 actionText 才渲染按钮，避免空态只报错不给出口 */
    actionText: { type: String, value: '' },
    loading: { type: Boolean, value: false },
  },
  methods: {
    onAction() {
      this.triggerEvent('action');
    },
  },
});
