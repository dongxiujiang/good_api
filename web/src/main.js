import { createApp } from 'vue';
import { ActionSheet, SwipeCell, Button, Tag, Dialog, ConfigProvider, PullRefresh } from 'vant';
import 'vant/lib/index.css';
import App from './App.vue';
import './style.css';

const app = createApp(App);
app.use(ActionSheet);
app.use(SwipeCell);
app.use(Button);
app.use(Tag);
app.use(Dialog);
app.use(ConfigProvider);
app.use(PullRefresh);
app.mount('#app');
