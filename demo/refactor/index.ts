/**
 * Muser 重构版 Demo
 * 一个简单的彩色方块示例
 */

import Element from '../../src/core/Element';

// ===== 子组件：小方块 =====
class Dot extends Element {
  render() {
    return (brush) => {
      const { color } = this.props as any;
      const ctx = this.context;
      
      ctx.fillStyle = color || 'white';
      ctx.fillRect(0, 0, 8, 8);
    };
  }
}

// ===== 主组件：彩色方块 =====
class ColorBox extends Element {
  // 子组件实例
  dot = new Dot({ width: 8, height: 8, cache: true });
  
  // 初始状态
  state = {
    color: '#ff6b6b',
    x: 50,
    y: 50,
  };
  
  created() {
    console.log('✅ ColorBox created!');
  }
  
  render() {
    return (brush) => {
      const ctx = this.context;
      const { color, x, y } = this.state;
      
      // 绘制背景
      ctx.fillStyle = '#f8f9fa';
      ctx.fillRect(0, 0, 400, 400);
      
      // 保存状态
      ctx.save();
      ctx.translate(x, y);
      
      // 绘制主方块
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 100, 100);
      
      // 绘制网格（使用子组件）
      for (let i = 0; i < 10; i++) {
        for (let j = 0; j < 10; j++) {
          const dotColor = i + j % 2 === 0 ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.1)';
          
          // TODO: 这里需要实现子组件调用
          ctx.fillStyle = dotColor;
          ctx.fillRect(i * 10 + 5, j * 10 + 5, 8, 8);
        }
      }
      
      ctx.restore();
      
      // 绘制文字
      ctx.fillStyle = '#333';
      ctx.font = '14px sans-serif';
      ctx.fillText(`Position: (${Math.round(x)}, ${Math.round(y)})`, 10, 380);
      ctx.fillText(`Color: ${color}`, 10, 395);
    };
  }
}

// ===== 应用初始化 =====
const canvas = document.getElementById('main') as HTMLCanvasElement;
const box = new ColorBox({
  canvas,
  width: 400,
  height: 400,
  cache: false, // 直接渲染到主 Canvas
});

// 初始化
box.init({} as any);

// ===== 控制按钮 =====
document.getElementById('btn-change-color')?.addEventListener('click', () => {
  const colors = ['#ff6b6b', '#4ecdc4', '#45b7d1', '#f7b731', '#5f27cd', '#00d2d3'];
  const randomColor = colors[Math.floor(Math.random() * colors.length)];
  box.setState({ color: randomColor });
});

document.getElementById('btn-move')?.addEventListener('click', () => {
  const x = Math.random() * 300;
  const y = Math.random() * 300;
  box.setState({ x, y });
});

document.getElementById('btn-animate')?.addEventListener('click', async () => {
  const x = Math.random() * 300;
  const y = Math.random() * 300;
  await box.smoothState({ x, y }, 1000);
  console.log('✅ Animation complete!');
});

document.getElementById('btn-reset')?.addEventListener('click', () => {
  box.setState({
    color: '#ff6b6b',
    x: 50,
    y: 50,
  });
});

console.log('🎨 Muser Demo initialized!');
