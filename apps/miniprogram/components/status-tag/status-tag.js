const { statusLabel, statusTone } = require('../../utils/status');

Component({
  properties: {
    status: { type: String, value: '' },
    reasonType: { type: String, value: '' },
    /** 需要覆盖文案时传，例如报名状态用"已报名"而不是"已通过" */
    label: { type: String, value: '' },
  },
  data: {
    text: '',
    tone: 'cancelled',
  },
  observers: {
    'status, reasonType, label': function (status, reasonType, label) {
      this.setData({
        text: label || statusLabel(status, reasonType),
        tone: statusTone(status, reasonType),
      });
    },
  },
});
