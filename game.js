// 游戏配置
const CANVAS_WIDTH = 400;
const CANVAS_HEIGHT = 700;
const LANE_COUNT = 4;
const LANE_WIDTH = CANVAS_WIDTH / LANE_COUNT;

// 透视配置
const PERSPECTIVE = {
    horizonY: 50,          // 天际线Y坐标(UI文字下方)
    roadStartY: 55,        // 道路开始Y坐标(天际线下方5像素)
    roadWidthBottom: CANVAS_WIDTH - 40,  // 道路底部(近处)宽度
    get roadWidthTop() {   // 道路顶部(远处)宽度 = 底部的一半
        return this.roadWidthBottom / 2;
    },
    scaleMin: 0.3,         // 远处最小缩放
    scaleMax: 1.0          // 近处最大缩放
};

// 计算透视缩放比例
function getPerspectiveScale(y) {
    if (y < PERSPECTIVE.roadStartY) {
        return PERSPECTIVE.scaleMin;
    }
    const t = (y - PERSPECTIVE.roadStartY) / (CANVAS_HEIGHT - PERSPECTIVE.roadStartY);
    return PERSPECTIVE.scaleMin + (PERSPECTIVE.scaleMax - PERSPECTIVE.scaleMin) * t;
}

// 计算透视X坐标(将车道坐标映射到透视道路上)
function getPerspectiveX(laneX, y) {
    if (y < PERSPECTIVE.roadStartY) {
        y = PERSPECTIVE.roadStartY;
    }
    const roadWidthAtY = PERSPECTIVE.roadWidthTop + (PERSPECTIVE.roadWidthBottom - PERSPECTIVE.roadWidthTop) * 
                         ((y - PERSPECTIVE.roadStartY) / (CANVAS_HEIGHT - PERSPECTIVE.roadStartY));
    
    const roadLeft = (CANVAS_WIDTH - roadWidthAtY) / 2;
    const normalizedX = laneX / CANVAS_WIDTH; // 0到1之间
    
    return roadLeft + normalizedX * roadWidthAtY;
}

// 游戏状态
let canvas, ctx;
let gameRunning = false;
let score = 0;
let highScore = localStorage.getItem('carRaceHighScore') || 0;
let baseSpeed = 3;  // 基础速度(对应30km/h)
let speedMultiplier = 1.0;  // 速度倍数(每200分×1.1)
let gameSpeed = baseSpeed * speedMultiplier;
let frameCount = 0;
let lastSpeedUpScore = 0;  // 上次加速时的分数

// 生命系统
let playerLives = 3;
let maxLives = 5;
let isInvincible = false;
let invincibleTimer = 0;
let invincibleDuration = 300; // 5秒 (60帧/秒 * 5)

// 机枪系统
let hasGun = false;
let gunBullets = 0;
let gunFireTimer = 0;
let gunFireRate = 30; // 每0.5秒发射一发

// 键盘状态
const keys = {
    ArrowUp: false,
    ArrowDown: false,
    ArrowLeft: false,
    ArrowRight: false
};

// 尾气粒子类
class ExhaustParticle {
    constructor(x, y, angle) {
        this.x = x;
        this.y = y;
        this.vx = Math.sin(angle) * (Math.random() * 2 + 1);
        this.vy = Math.cos(angle) * (Math.random() * 2 + 3) + gameSpeed;
        this.life = 1;
        this.decay = 0.03 + Math.random() * 0.02;
        this.size = Math.random() * 6 + 4;
        this.grow = 0.3;
    }
    
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.size += this.grow;
        this.life -= this.decay;
    }
    
    draw() {
        ctx.save();
        ctx.globalAlpha = this.life * 0.6;
        
        // 渐变烟雾效果
        const gradient = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, this.size);
        gradient.addColorStop(0, 'rgba(200, 200, 200, 0.8)');
        gradient.addColorStop(0.5, 'rgba(150, 150, 150, 0.5)');
        gradient.addColorStop(1, 'rgba(100, 100, 100, 0)');
        
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 漂移痕迹类
class SkidMark {
    constructor(x, y, width) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = 15;
        this.life = 1;
        this.decay = 0.005;
    }
    
    update() {
        this.y += gameSpeed;
        this.life -= this.decay;
    }
    
    draw() {
        ctx.save();
        ctx.globalAlpha = this.life * 0.4;
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(this.x, this.y, this.width, this.height);
        ctx.restore();
    }
}

// 玩家汽车类
class PlayerCar {
    constructor() {
        this.width = 60;
        this.height = 100;
        this.x = CANVAS_WIDTH / 2 - this.width / 2;
        this.y = CANVAS_HEIGHT - 150;
        this.speedX = 0;
        this.speedY = 0;
        this.maxSpeedX = 8;
        this.maxSpeedY = 10;
        this.acceleration = 0.5;
        this.friction = 0.92;
        this.color = '#8e44ad';  // 紫色主色调
        this.secondaryColor = '#ffffff';  // 白色副色调
        this.angle = 0;
        this.exhaustParticles = [];
        this.skidMarks = [];
        this.exhaustTimer = 0;
        this.ferrariImage = null;
    }
    
    // 初始化图片（在图片加载完成后调用）
    initImage() {
        if (!this.ferrariImage) {
            this.ferrariImage = createRotatedFerrariImage();
        }
    }
    
    update() {
        // 处理键盘输入
        if (keys.ArrowLeft) {
            this.speedX -= this.acceleration;
        }
        if (keys.ArrowRight) {
            this.speedX += this.acceleration;
        }
        // 上下键控制车辆在道路上的位置,不影响游戏速度
        if (keys.ArrowUp) {
            this.speedY -= this.acceleration;
        }
        if (keys.ArrowDown) {
            this.speedY += this.acceleration;
        }
        
        // 应用摩擦力
        this.speedX *= this.friction;
        this.speedY *= this.friction;
        
        // 限制最大速度
        this.speedX = Math.max(-this.maxSpeedX, Math.min(this.maxSpeedX, this.speedX));
        this.speedY = Math.max(-this.maxSpeedY, Math.min(this.maxSpeedY, this.speedY));
        
        // 计算漂移角度（根据横向速度）
        const targetAngle = (this.speedX / this.maxSpeedX) * 0.3;
        this.angle += (targetAngle - this.angle) * 0.15;
        
        // 更新位置
        this.x += this.speedX;
        this.y += this.speedY;
        
        // 边界检测
        if (this.x < 0) {
            this.x = 0;
            this.speedX = 0;
            this.angle = 0;
        }
        if (this.x > CANVAS_WIDTH - this.width) {
            this.x = CANVAS_WIDTH - this.width;
            this.speedX = 0;
            this.angle = 0;
        }
        if (this.y < 100) {
            this.y = 100;
            this.speedY = 0;
        }
        if (this.y > CANVAS_HEIGHT - this.height - 20) {
            this.y = CANVAS_HEIGHT - this.height - 20;
            this.speedY = 0;
        }
        
        // 生成尾气粒子
        this.exhaustTimer++;
        const exhaustRate = Math.max(2, 5 - Math.floor(gameSpeed / 3));
        if (this.exhaustTimer >= exhaustRate) {
            this.exhaustTimer = 0;
            // 左右两个排气管
            const leftExhaustX = this.x + 8;
            const rightExhaustX = this.x + this.width - 8;
            const exhaustY = this.y + this.height - 5;
            
            this.exhaustParticles.push(new ExhaustParticle(leftExhaustX, exhaustY, this.angle));
            this.exhaustParticles.push(new ExhaustParticle(rightExhaustX, exhaustY, this.angle));
        }
        
        // 生成漂移痕迹（当横向速度较大时）
        if (Math.abs(this.speedX) > 4) {
            const skidY = this.y + this.height - 20;
            const leftSkidX = this.x + 5;
            const rightSkidX = this.x + this.width - 10;
            
            this.skidMarks.push(new SkidMark(leftSkidX, skidY, 8));
            this.skidMarks.push(new SkidMark(rightSkidX, skidY, 8));
        }
        
        // 更新尾气粒子
        this.exhaustParticles = this.exhaustParticles.filter(p => {
            p.update();
            return p.life > 0;
        });
        
        // 更新漂移痕迹
        this.skidMarks = this.skidMarks.filter(s => {
            s.update();
            return s.life > 0;
        });
    }
    
    draw() {
        ctx.save();
        
        // 先绘制漂移痕迹
        this.skidMarks.forEach(skid => skid.draw());
        
        // 再绘制尾气粒子
        this.exhaustParticles.forEach(particle => particle.draw());
        
        // 计算透视缩放
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x + this.width / 2, this.y);
        
        // 缩放后的尺寸
        const scaledWidth = this.width * scale;
        const scaledHeight = this.height * scale;
        
        // 移动到透视位置中心并应用旋转
        ctx.translate(perspectiveX, this.y + scaledHeight / 2);
        ctx.rotate(this.angle);
        ctx.translate(-perspectiveX, -(this.y + scaledHeight / 2));
        
        // 如果有法拉利图片，使用它
        if (this.ferrariImage) {
            // 绘制法拉利图片（去掉阴影）
            ctx.drawImage(this.ferrariImage, 
                          perspectiveX - scaledWidth/2, this.y, 
                          scaledWidth, scaledHeight);
        } else {
            // 使用默认绘制(传递透视参数)
            this.drawDefaultCar(perspectiveX, scaledWidth, scaledHeight);
        }
        
        ctx.restore();
    }
    
    drawDefaultCar(perspectiveX, scaledWidth, scaledHeight) {
        // 调整所有坐标以透视中心为基准
        const x = perspectiveX - scaledWidth / 2;
        const y = this.y;
        const width = scaledWidth;
        const height = scaledHeight;
        
        // 法拉利风格车身 - 紫色主体（去掉阴影）
        ctx.fillStyle = this.color;
        ctx.fillRect(x, y, width, height);
        
        // 白色条纹装饰（法拉利经典双条纹）
        ctx.fillStyle = this.secondaryColor;
        // 引擎盖中央白条纹
        ctx.fillRect(x + width/2 - 4*scaledWidth/60, y, 8*scaledWidth/60, 25*scaledHeight/100);
        // 车顶白色条纹
        ctx.fillRect(x + width/2 - 3*scaledWidth/60, y + 15*scaledHeight/100, 6*scaledWidth/60, height - 30*scaledHeight/100);
        // 尾部白色条纹
        ctx.fillRect(x + width/2 - 4*scaledWidth/60, y + height - 20*scaledHeight/100, 8*scaledWidth/60, 20*scaledHeight/100);
        
        // 侧面白色装饰条
        ctx.fillRect(x, y + 30*scaledHeight/100, 5*scaledWidth/60, height - 50*scaledHeight/100);
        ctx.fillRect(x + width - 5*scaledWidth/60, y + 30*scaledHeight/100, 5*scaledWidth/60, height - 50*scaledHeight/100);
        
        // 挡风玻璃（深色玻璃）
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x + 6*scaledWidth/60, y + 18*scaledHeight/100, width - 12*scaledWidth/60, 18*scaledHeight/100);
        // 玻璃高光
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(x + 8*scaledWidth/60, y + 20*scaledHeight/100, width - 16*scaledWidth/60, 5*scaledHeight/100);
        
        // 后窗
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x + 6*scaledWidth/60, y + height - 38*scaledHeight/100, width - 12*scaledWidth/60, 12*scaledHeight/100);
        
        // 前大灯（锐利的法拉利风格）
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(x + 2*scaledWidth/60, y + 8*scaledHeight/100);
        ctx.lineTo(x + 12*scaledWidth/60, y + 5*scaledHeight/100);
        ctx.lineTo(x + 12*scaledWidth/60, y + 12*scaledHeight/100);
        ctx.lineTo(x + 2*scaledWidth/60, y + 15*scaledHeight/100);
        ctx.closePath();
        ctx.fill();
        
        ctx.beginPath();
        ctx.moveTo(x + width - 2*scaledWidth/60, y + 8*scaledHeight/100);
        ctx.lineTo(x + width - 12*scaledWidth/60, y + 5*scaledHeight/100);
        ctx.lineTo(x + width - 12*scaledWidth/60, y + 12*scaledHeight/100);
        ctx.lineTo(x + width - 2*scaledWidth/60, y + 15*scaledHeight/100);
        ctx.closePath();
        ctx.fill();
        
        // 前大灯发光效果
        ctx.fillStyle = 'rgba(255,255,200,0.6)';
        ctx.fillRect(x - 5*scaledWidth/60, y + 6*scaledHeight/100, 8*scaledWidth/60, 10*scaledHeight/100);
        ctx.fillRect(x + width - 3*scaledWidth/60, y + 6*scaledHeight/100, 8*scaledWidth/60, 10*scaledHeight/100);
        
        // 尾灯（圆形法拉利风格）
        ctx.fillStyle = '#c0392b';
        ctx.beginPath();
        ctx.arc(x + 8*scaledWidth/60, y + height - 8*scaledHeight/100, 5*scaledWidth/60, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + width - 8*scaledWidth/60, y + height - 8*scaledHeight/100, 5*scaledWidth/60, 0, Math.PI * 2);
        ctx.fill();
        
        // 尾灯发光
        ctx.fillStyle = 'rgba(231, 76, 60, 0.5)';
        ctx.beginPath();
        ctx.arc(x + 8*scaledWidth/60, y + height - 8*scaledHeight/100, 8*scaledWidth/60, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + width - 8*scaledWidth/60, y + height - 8*scaledHeight/100, 8*scaledWidth/60, 0, Math.PI * 2);
        ctx.fill();
        
        // 法拉利标志（简化版跃马标志位置）
        ctx.fillStyle = '#f1c40f';
        ctx.beginPath();
        ctx.arc(x + width/2, y + 35*scaledHeight/100, 4*scaledWidth/60, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#000';
        ctx.font = `bold ${Math.max(4, 6*scaledWidth/60)}px Arial`;
        ctx.textAlign = 'center';
        ctx.fillText('F', x + width/2, y + 37*scaledHeight/100);
        
        // 车轮（法拉利风格银色轮毂）
        const wheelAngle = this.angle * 2;
        
        // 左前轮
        this.drawFerrariWheel(x - 3*scaledWidth/60, y + 12*scaledHeight/100, wheelAngle, scaledWidth, scaledHeight);
        // 右前轮
        this.drawFerrariWheel(x + width - 3*scaledWidth/60, y + 12*scaledHeight/100, wheelAngle, scaledWidth, scaledHeight);
        // 左后轮
        this.drawFerrariWheel(x - 3*scaledWidth/60, y + height - 27*scaledHeight/100, 0, scaledWidth, scaledHeight);
        // 右后轮
        this.drawFerrariWheel(x + width - 3*scaledWidth/60, y + height - 27*scaledHeight/100, 0, scaledWidth, scaledHeight);
        
        // 侧裙空气动力学装饰
        ctx.fillStyle = '#6c3483';
        ctx.fillRect(x + 3*scaledWidth/60, y + 45*scaledHeight/100, width - 6*scaledWidth/60, 4*scaledHeight/100);
    }
    
    drawFerrariWheel(x, y, angle, scaledWidth, scaledHeight) {
        const scale = scaledWidth / 60; // 基于原始宽度的缩放比例
        
        ctx.save();
        ctx.translate(x + 3*scale, y + 7.5*scale);
        ctx.rotate(angle);
        
        // 轮胎
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(-4*scale, -8*scale, 8*scale, 16*scale);
        
        // 银色轮毂
        ctx.fillStyle = '#c0c0c0';
        ctx.fillRect(-2*scale, -6*scale, 4*scale, 12*scale);
        
        // 轮毂中心
        ctx.fillStyle = '#8e44ad';
        ctx.beginPath();
        ctx.arc(0, 0, 2*scale, 0, Math.PI * 2);
        ctx.fill();
        
        // 轮毂辐条效果
        ctx.fillStyle = '#e0e0e0';
        ctx.fillRect(-0.5*scale, -5*scale, 1*scale, 10*scale);
        
        ctx.restore();
    }
    
    getBounds() {
        return {
            x: this.x + 5,
            y: this.y + 5,
            width: this.width - 10,
            height: this.height - 10
        };
    }
}

// 障碍物基类
class Obstacle {
    constructor(x, y, width, height, type) {
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
        this.type = type;
        this.passed = false;
        
        // 为小汽车随机分配颜色
        if (type === 'car') {
            const colors = [
                { body: '#3498db', top: '#2980b9' },     // 蓝色
                { body: '#e74c3c', top: '#c0392b' },     // 红色
                { body: '#2ecc71', top: '#27ae60' }      // 绿色
            ];
            this.carColor = colors[Math.floor(Math.random() * colors.length)];
        }
        
        // 车辆变道逻辑
        if (type === 'car' || type === 'truck') {
            this.willChangeLane = Math.random() < 0.3; // 30%概率变道
            if (this.willChangeLane) {
                this.changeLaneDirection = Math.random() < 0.5 ? -1 : 1; // -1左转, 1右转
                this.changeLaneTimer = 30 + Math.random() * 60; // 变道延迟(0.5-1.5秒) - 提前了
                this.changeLaneWarningTime = 30; // 提前0.5秒闪灯
                this.isChangingLane = false;
                this.changeLaneDuration = 30; // 变道持续时间(0.5秒)
                this.changeLaneProgress = 0;
                this.originalX = x;
            }
            this.blinkTimer = 0;
            this.showBlinker = false;
        }
    }
    
    update() {
        this.y += gameSpeed;
        
        // 车辆变道逻辑
        if ((this.type === 'car' || this.type === 'truck') && this.willChangeLane) {
            this.changeLaneTimer--;
            
            // 闪灯阶段(变道前1秒)
            if (this.changeLaneTimer <= this.changeLaneWarningTime && this.changeLaneTimer > 0) {
                this.blinkTimer++;
                if (this.blinkTimer % 10 === 0) { // 每10帧切换一次
                    this.showBlinker = !this.showBlinker;
                }
            }
            
            // 开始变道
            if (this.changeLaneTimer <= 0 && !this.isChangingLane && this.changeLaneProgress === 0) {
                this.isChangingLane = true;
                this.originalX = this.x;
            }
            
            // 执行变道
            if (this.isChangingLane && this.changeLaneProgress < this.changeLaneDuration) {
                this.changeLaneProgress++;
                const progress = this.changeLaneProgress / this.changeLaneDuration;
                // 平滑变道曲线
                const easedProgress = progress < 0.5 
                    ? 2 * progress * progress 
                    : 1 - Math.pow(-2 * progress + 2, 2) / 2;
                
                this.x = this.originalX + this.changeLaneDirection * LANE_WIDTH * easedProgress;
                
                // 变道完成
                if (this.changeLaneProgress >= this.changeLaneDuration) {
                    this.isChangingLane = false;
                    this.showBlinker = false;
                    this.willChangeLane = false; // 只变道一次
                }
            }
        }
    }
    
    draw() {
        ctx.save();
        
        // 计算透视缩放
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x + this.width / 2, this.y);
        
        // 缩放后的尺寸
        const scaledWidth = this.width * scale;
        const scaledHeight = this.height * scale;
        
        // 调整绘制位置(以中心点为准)
        const drawX = perspectiveX - scaledWidth / 2;
        const drawY = this.y;
        
        switch(this.type) {
            case 'pedestrian':
                this.drawPedestrian(drawX, drawY, scaledWidth, scaledHeight, scale);
                break;
            case 'animal':
                this.drawAnimal(drawX, drawY, scaledWidth, scaledHeight, scale);
                break;
            case 'car':
                this.drawCar(drawX, drawY, scaledWidth, scaledHeight, scale);
                // 绘制转向灯
                if (this.showBlinker) {
                    this.drawBlinker(drawX, drawY, scaledWidth, scaledHeight, scale);
                }
                break;
            case 'truck':
                this.drawTruck(drawX, drawY, scaledWidth, scaledHeight, scale);
                // 绘制转向灯
                if (this.showBlinker) {
                    this.drawBlinker(drawX, drawY, scaledWidth, scaledHeight, scale);
                }
                break;
        }
        
        ctx.restore();
    }
    
    drawPedestrian(x, y, width, height, scale) {
        // 身体
        ctx.fillStyle = '#3498db';
        ctx.fillRect(x + 10*scale, y + 15*scale, width - 20*scale, height - 15*scale);
        // 头
        ctx.fillStyle = '#f1c40f';
        ctx.beginPath();
        ctx.arc(x + width/2, y + 10*scale, 8*scale, 0, Math.PI * 2);
        ctx.fill();
        // 腿
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x + 12*scale, y + height - 15*scale, 8*scale, 15*scale);
        ctx.fillRect(x + width - 20*scale, y + height - 15*scale, 8*scale, 15*scale);
    }
    
    drawAnimal(x, y, width, height, scale) {
        // 身体
        ctx.fillStyle = '#e67e22';
        ctx.fillRect(x + 5*scale, y + 15*scale, width - 10*scale, height - 25*scale);
        // 头
        ctx.fillRect(x + width - 15*scale, y + 8*scale, 12*scale, 12*scale);
        // 耳朵
        ctx.fillRect(x + width - 15*scale, y + 2*scale, 4*scale, 8*scale);
        ctx.fillRect(x + width - 7*scale, y + 2*scale, 4*scale, 8*scale);
        // 尾巴
        ctx.fillRect(x, y + 10*scale, 8*scale, 4*scale);
        // 腿
        ctx.fillRect(x + 8*scale, y + height - 10*scale, 6*scale, 10*scale);
        ctx.fillRect(x + width - 14*scale, y + height - 10*scale, 6*scale, 10*scale);
    }
    
    drawBlinker(x, y, width, height, scale) {
        // 转向灯(黄色闪烁)
        ctx.fillStyle = '#f39c12';
        ctx.shadowColor = '#f39c12';
        ctx.shadowBlur = 10 * scale;
        
        if (this.changeLaneDirection === -1) {
            // 左转向灯
            ctx.beginPath();
            ctx.arc(x - 5*scale, y + height/2, 6*scale, 0, Math.PI * 2);
            ctx.fill();
        } else {
            // 右转向灯
            ctx.beginPath();
            ctx.arc(x + width + 5*scale, y + height/2, 6*scale, 0, Math.PI * 2);
            ctx.fill();
        }
        
        ctx.shadowBlur = 0;
    }
    
    drawCar(x, y, width, height, scale) {
        // 小汽车 - 轿车造型
        // 使用对象的颜色属性
        const bodyColor = this.carColor ? this.carColor.body : '#3498db';
        const topColor = this.carColor ? this.carColor.top : '#2980b9';
        
        // 车身
        ctx.fillStyle = bodyColor;
        ctx.fillRect(x + 2*scale, y + 25*scale, width - 4*scale, height - 25*scale);
        
        // 车顶
        ctx.fillStyle = topColor;
        ctx.fillRect(x + 8*scale, y + 15*scale, width - 16*scale, 30*scale);
        
        // 前挡风玻璃
        ctx.fillStyle = '#34495e';
        ctx.beginPath();
        ctx.moveTo(x + 8*scale, y + 15*scale);
        ctx.lineTo(x + width - 8*scale, y + 15*scale);
        ctx.lineTo(x + width - 5*scale, y + 25*scale);
        ctx.lineTo(x + 5*scale, y + 25*scale);
        ctx.closePath();
        ctx.fill();
        
        // 后挡风玻璃
        ctx.fillStyle = '#34495e';
        ctx.fillRect(x + 10*scale, y + 45*scale, width - 20*scale, 15*scale);
        
        // 前大灯
        ctx.fillStyle = '#f1c40f';
        ctx.fillRect(x, y + 5*scale, 8*scale, 8*scale);
        ctx.fillRect(x + width - 8*scale, y + 5*scale, 8*scale, 8*scale);
        
        // 前保险杠
        ctx.fillStyle = '#95a5a6';
        ctx.fillRect(x + 5*scale, y, width - 10*scale, 5*scale);
        
        // 尾灯
        ctx.fillStyle = '#e74c3c';
        ctx.fillRect(x + 3*scale, y + height - 8*scale, 10*scale, 6*scale);
        ctx.fillRect(x + width - 13*scale, y + height - 8*scale, 10*scale, 6*scale);
        
        // 车轮
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x - 2*scale, y + 12*scale, 6*scale, 15*scale);
        ctx.fillRect(x + width - 4*scale, y + 12*scale, 6*scale, 15*scale);
        ctx.fillRect(x - 2*scale, y + height - 27*scale, 6*scale, 15*scale);
        ctx.fillRect(x + width - 4*scale, y + height - 27*scale, 6*scale, 15*scale);
        
        // 轮毂
        ctx.fillStyle = '#bdc3c7';
        ctx.fillRect(x, y + 16*scale, 2*scale, 7*scale);
        ctx.fillRect(x + width - 2*scale, y + 16*scale, 2*scale, 7*scale);
        ctx.fillRect(x, y + height - 23*scale, 2*scale, 7*scale);
        ctx.fillRect(x + width - 2*scale, y + height - 23*scale, 2*scale, 7*scale);
    }
    
    drawTruck(x, y, width, height, scale) {
        // 大卡车 - 货车造型
        // 车厢
        ctx.fillStyle = '#e67e22';  // 橙色货厢
        ctx.fillRect(x + 2*scale, y + 28*scale, width - 4*scale, height - 38*scale);
        
        // 车厢顶部遮阳棚
        ctx.fillStyle = '#d35400';
        ctx.fillRect(x, y + 25*scale, width, 3*scale);
        
        // 驾驶室
        ctx.fillStyle = '#c0392b';  // 红色驾驶室
        ctx.fillRect(x + 4*scale, y + 5*scale, width - 8*scale, 28*scale);
        
        // 驾驶室顶部
        ctx.fillStyle = '#a93226';
        ctx.fillRect(x + 6*scale, y, width - 12*scale, 5*scale);
        
        // 挡风玻璃
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x + 10*scale, y + 8*scale, width - 20*scale, 18*scale);
        
        // 玻璃高光
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(x + 12*scale, y + 10*scale, width - 24*scale, 6*scale);
        
        // 前保险杠和格栅
        ctx.fillStyle = '#7f8c8d';
        ctx.fillRect(x + 8*scale, y + 28*scale, width - 16*scale, 4*scale);
        
        // 车灯
        ctx.fillStyle = '#f39c12';
        ctx.fillRect(x + 6*scale, y + 28*scale, 8*scale, 6*scale);
        ctx.fillRect(x + width - 14*scale, y + 28*scale, 8*scale, 6*scale);
        
        // 车轮(大轮子)
        ctx.fillStyle = '#2c3e50';
        ctx.fillRect(x - 3*scale, y + 18*scale, 8*scale, 16*scale);
        ctx.fillRect(x + width - 5*scale, y + 18*scale, 8*scale, 16*scale);
        ctx.fillRect(x - 3*scale, y + height - 22*scale, 8*scale, 16*scale);
        ctx.fillRect(x + width - 5*scale, y + height - 22*scale, 8*scale, 16*scale);
        
        // 轮毂
        ctx.fillStyle = '#95a5a6';
        ctx.fillRect(x, y + 22*scale, 3*scale, 8*scale);
        ctx.fillRect(x + width - 3*scale, y + 22*scale, 3*scale, 8*scale);
        ctx.fillRect(x, y + height - 18*scale, 3*scale, 8*scale);
        ctx.fillRect(x + width - 3*scale, y + height - 18*scale, 3*scale, 8*scale);
        
        // 车厢装饰条
        ctx.strokeStyle = '#d35400';
        ctx.lineWidth = 2*scale;
        ctx.beginPath();
        ctx.moveTo(x + 2*scale, y + 40*scale);
        ctx.lineTo(x + width - 2*scale, y + 40*scale);
        ctx.stroke();
    }
    
    getBounds() {
        return {
            x: this.x + 3,
            y: this.y + 3,
            width: this.width - 6,
            height: this.height - 6
        };
    }
}

// 道路标记类
class RoadMarker {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.width = 6;
        this.height = 40;
    }
    
    update() {
        this.y += gameSpeed;
        if (this.y > CANVAS_HEIGHT) {
            this.y = PERSPECTIVE.roadStartY;
        }
    }
    
    draw() {
        // 计算透视效果
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x + this.width / 2, this.y);
        
        const scaledWidth = this.width * scale;
        const scaledHeight = this.height * scale;
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.fillRect(perspectiveX - scaledWidth / 2, this.y, scaledWidth, scaledHeight);
    }
}

// 粒子效果类
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 4;
        this.vy = (Math.random() - 0.5) * 4;
        this.life = 1;
        this.decay = 0.02;
        this.color = color;
        this.size = Math.random() * 4 + 2;
    }
    
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
        this.size *= 0.98;
    }
    
    draw() {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 道具类
class PowerUp {
    constructor(x, y, type) {
        this.x = x;
        this.y = y;
        this.width = 40;
        this.height = 40;
        this.type = type; // 'shield', 'health', 'gun'
        this.passed = false;
        this.bubblePhase = 0;
    }
    
    update() {
        this.y += gameSpeed;
        this.bubblePhase += 0.1;
    }
    
    draw() {
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x + this.width / 2, this.y);
        const scaledSize = this.width * scale;
        
        ctx.save();
        
        // 绘制泡泡
        ctx.strokeStyle = `rgba(200, 200, 255, ${0.5 + Math.sin(this.bubblePhase) * 0.3})`;
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.arc(perspectiveX, this.y, scaledSize / 2, 0, Math.PI * 2);
        ctx.stroke();
        
        // 绘制道具图标
        ctx.fillStyle = this.getColor();
        ctx.font = `${Math.max(20, 30 * scale)}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.getIcon(), perspectiveX, this.y);
        
        ctx.restore();
    }
    
    getIcon() {
        switch(this.type) {
            case 'shield': return '🛡️';
            case 'health': return '❤️';
            case 'gun': return '🔫';
            default: return '?';
        }
    }
    
    getColor() {
        switch(this.type) {
            case 'shield': return '#3498db';
            case 'health': return '#e74c3c';
            case 'gun': return '#f39c12';
            default: return '#fff';
        }
    }
    
    getBounds() {
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x + this.width / 2, this.y);
        const scaledSize = this.width * scale;
        return {
            x: perspectiveX - scaledSize / 2,
            y: this.y - scaledSize / 2,
            width: scaledSize,
            height: scaledSize
        };
    }
}

// 子弹类
class Bullet {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.width = 6;
        this.height = 12;
        this.speed = -15; // 向上飞行
    }
    
    update() {
        this.y += this.speed;
    }
    
    draw() {
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x, this.y);
        const scaledWidth = this.width * scale;
        const scaledHeight = this.height * scale;
        
        ctx.save();
        ctx.fillStyle = '#f39c12';
        ctx.shadowColor = '#f39c12';
        ctx.shadowBlur = 5 * scale;
        ctx.fillRect(perspectiveX - scaledWidth / 2, this.y, scaledWidth, scaledHeight);
        ctx.restore();
    }
    
    getBounds() {
        const scale = getPerspectiveScale(this.y);
        const perspectiveX = getPerspectiveX(this.x, this.y);
        const scaledWidth = this.width * scale;
        const scaledHeight = this.height * scale;
        return {
            x: perspectiveX - scaledWidth / 2,
            y: this.y,
            width: scaledWidth,
            height: scaledHeight
        };
    }
}

// 浮动文字类
class FloatingText {
    constructor(x, y, text, color) {
        this.x = x;
        this.y = y;
        this.text = text;
        this.color = color;
        this.life = 1;
        this.decay = 0.01;
        this.vy = -2;
    }
    
    update() {
        this.y += this.vy;
        this.life -= this.decay;
    }
    
    draw() {
        ctx.save();
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.font = 'bold 24px Arial';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.strokeText(this.text, this.x, this.y);
        ctx.fillText(this.text, this.x, this.y);
        ctx.restore();
    }
}

// 山脉轮廓类
class MountainRange {
    constructor() {
        this.points = [];
        this.generatePoints();
    }
    
    generatePoints() {
        // 生成山脉轮廓点
        const segmentCount = 15;
        const startY = PERSPECTIVE.roadStartY;
        
        for (let i = 0; i <= segmentCount; i++) {
            const y = startY + (CANVAS_HEIGHT - startY) * (i / segmentCount);
            const baseHeight = 40 + Math.sin(i * 0.8) * 30;
            const variation = Math.sin(i * 1.5) * 15;
            const height = baseHeight + variation;
            
            this.points.push({
                y: y,
                height: height,
                offsetY: 0
            });
        }
    }
    
    update() {
        // 山脉移动速度是车速的1/3
        this.points.forEach(point => {
            point.offsetY += gameSpeed / 3;
        });
        
        // 循环滚动
        if (this.points[0].offsetY > 50) {
            const shift = this.points[0].offsetY - 50;
            this.points.forEach(point => {
                point.offsetY -= shift;
            });
        }
    }
    
    draw() {
        ctx.save();
        ctx.fillStyle = '#2c3e50';
        ctx.strokeStyle = '#34495e';
        ctx.lineWidth = 2;
        
        ctx.beginPath();
        ctx.moveTo(0, PERSPECTIVE.roadStartY);
        
        this.points.forEach(point => {
            const drawY = point.y + point.offsetY;
            if (drawY >= PERSPECTIVE.roadStartY && drawY <= CANVAS_HEIGHT) {
                ctx.lineTo(point.height, drawY);
            }
        });
        
        ctx.lineTo(0, CANVAS_HEIGHT);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        
        ctx.restore();
    }
}

// 树木类
class Tree {
    constructor(x, y, type, side) {
        this.baseX = x;  // 基准X坐标(屏幕下方位置)
        this.x = x;
        this.y = y;
        this.type = type; // 'pine', 'plane', 'apple'
        this.side = side; // 'left' or 'right'
        this.baseSize = 30 + Math.random() * 20;
        this.offsetX = Math.random() * 20 - 10; // 固定的随机偏移量
        
        // 根据初始Y坐标计算初始X位置(考虑透视)
        this.updatePosition();
    }
    
    updatePosition() {
        // 根据Y坐标计算当前应该在道路的哪个位置(透视效果)
        const t = Math.max(0, Math.min(1, (this.y - PERSPECTIVE.roadStartY) / (CANVAS_HEIGHT - PERSPECTIVE.roadStartY)));
        const roadWidthAtY = PERSPECTIVE.roadWidthTop + (PERSPECTIVE.roadWidthBottom - PERSPECTIVE.roadWidthTop) * t;
        
        if (this.side === 'left') {
            const roadLeftEdge = (CANVAS_WIDTH - roadWidthAtY) / 2;
            this.x = roadLeftEdge - 30 + this.offsetX; // 使用固定偏移量
        } else {
            const roadRightEdge = (CANVAS_WIDTH + roadWidthAtY) / 2;
            this.x = roadRightEdge + 10 + this.offsetX; // 使用固定偏移量
        }
    }
    
    update() {
        this.y += gameSpeed;
        // 每次更新Y坐标后,重新计算X坐标以保持沿道路排列
        this.updatePosition();
    }
    
    draw() {
        const scale = getPerspectiveScale(this.y);
        const size = this.baseSize * scale;
        
        ctx.save();
        
        switch(this.type) {
            case 'pine':
                this.drawPineTree(size);
                break;
            case 'plane':
                this.drawPlaneTree(size);
                break;
            case 'apple':
                this.drawAppleTree(size);
                break;
        }
        
        ctx.restore();
    }
    
    drawPineTree(size) {
        // 树干
        ctx.fillStyle = '#5d4037';
        ctx.fillRect(this.x - size * 0.1, this.y, size * 0.2, size * 0.6);
        
        // 三角形树冠（松树）
        ctx.fillStyle = '#2e7d32';
        for (let i = 0; i < 3; i++) {
            const offset = i * size * 0.2;
            ctx.beginPath();
            ctx.moveTo(this.x, this.y - size * 0.3 - offset);
            ctx.lineTo(this.x - size * 0.4, this.y + size * 0.1 - offset);
            ctx.lineTo(this.x + size * 0.4, this.y + size * 0.1 - offset);
            ctx.closePath();
            ctx.fill();
        }
    }
    
    drawPlaneTree(size) {
        // 树干
        ctx.fillStyle = '#6d4c41';
        ctx.fillRect(this.x - size * 0.08, this.y, size * 0.16, size * 0.5);
        
        // 圆形树冠（梧桐）
        ctx.fillStyle = '#4caf50';
        ctx.beginPath();
        ctx.arc(this.x, this.y - size * 0.2, size * 0.35, 0, Math.PI * 2);
        ctx.fill();
        
        // 多个叶簇
        ctx.beginPath();
        ctx.arc(this.x - size * 0.2, this.y - size * 0.1, size * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(this.x + size * 0.2, this.y - size * 0.1, size * 0.25, 0, Math.PI * 2);
        ctx.fill();
    }
    
    drawAppleTree(size) {
        // 树干
        ctx.fillStyle = '#795548';
        ctx.fillRect(this.x - size * 0.1, this.y, size * 0.2, size * 0.55);
        
        // 圆润树冠（苹果树）
        ctx.fillStyle = '#66bb6a';
        ctx.beginPath();
        ctx.arc(this.x, this.y - size * 0.25, size * 0.4, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.beginPath();
        ctx.arc(this.x - size * 0.25, this.y - size * 0.15, size * 0.3, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.beginPath();
        ctx.arc(this.x + size * 0.25, this.y - size * 0.15, size * 0.3, 0, Math.PI * 2);
        ctx.fill();
        
        // 苹果装饰
        if (size > 15) {
            ctx.fillStyle = '#e53935';
            for (let i = 0; i < 3; i++) {
                const appleX = this.x + (Math.random() - 0.5) * size * 0.5;
                const appleY = this.y - size * 0.2 + (Math.random() - 0.5) * size * 0.3;
                ctx.beginPath();
                ctx.arc(appleX, appleY, size * 0.08, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }
}

// 游戏对象
let player;
let obstacles = [];
let roadMarkers = [];
let particles = [];
let leftTrees = [];  // 左侧树木
let rightTrees = []; // 右侧树木
let powerUps = [];   // 道具
let bullets = [];    // 子弹
let floatingTexts = []; // 浮动文字
let ferrariImage = null;
let ferrariImageLoaded = false;

// 加载法拉利图片
function loadFerrariImage() {
    return new Promise((resolve) => {
        ferrariImage = new Image();
        ferrariImage.onload = () => {
            ferrariImageLoaded = true;
            console.log('法拉利图片加载成功:', ferrariImage.width, 'x', ferrariImage.height);
            resolve();
        };
        ferrariImage.onerror = (e) => {
            console.log('法拉利图片加载失败，使用默认绘制', e);
            resolve();
        };
        ferrariImage.src = 'ferrari.png';
    });
}

// 旋转法拉利图片（顺时针90度）
function createRotatedFerrariImage() {
    if (!ferrariImageLoaded || !ferrariImage) {
        console.log('法拉利图片未加载');
        return null;
    }
    
    console.log('开始旋转法拉利图片...');
    
    // 创建一个画布来容纳旋转后的图片
    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');
    
    // 顺时针旋转90度，需要交换宽高
    tempCanvas.width = ferrariImage.height;
    tempCanvas.height = ferrariImage.width;
    
    // 保存上下文
    tempCtx.save();
    
    // 移动到画布中心并顺时针旋转90度
    tempCtx.translate(tempCanvas.width / 2, tempCanvas.height / 2);
    tempCtx.rotate(Math.PI / 2);  // 顺时针90度
    
    // 绘制原图（居中）
    tempCtx.drawImage(ferrariImage, -ferrariImage.width / 2, -ferrariImage.height / 2);
    
    // 恢复上下文
    tempCtx.restore();
    
    console.log('法拉利图片旋转成功! 尺寸:', tempCanvas.width, 'x', tempCanvas.height);
    
    return tempCanvas;
}

// 初始化游戏
async function init() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    
    // 设置高分显示
    document.getElementById('highScore').textContent = highScore;
    
    // 尝试加载法拉利图片
    await loadFerrariImage();
    
    // 初始化道路标记(从天际线下方5像素处开始)
    for (let i = 0; i < LANE_COUNT - 1; i++) {
        for (let j = 0; j < 10; j++) {
            roadMarkers.push(new RoadMarker(
                (i + 1) * LANE_WIDTH - 3,
                PERSPECTIVE.roadStartY + j * 80
            ));
        }
    }
    
    // 初始化左右两侧树木
    spawnInitialTrees();
    
    // 键盘事件监听
    document.addEventListener('keydown', (e) => {
        if (keys.hasOwnProperty(e.code)) {
            keys[e.code] = true;
            e.preventDefault();
        }
    });
    
    document.addEventListener('keyup', (e) => {
        if (keys.hasOwnProperty(e.code)) {
            keys[e.code] = false;
            e.preventDefault();
        }
    });
    
    // 触摸控制
    let touchStartX = 0;
    let touchStartY = 0;
    let isTouching = false;
    
    // 获取canvas相对坐标
    function getCanvasCoordinates(touch) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: (touch.clientX - rect.left) * (CANVAS_WIDTH / rect.width),
            y: (touch.clientY - rect.top) * (CANVAS_HEIGHT / rect.height)
        };
    }
    
    canvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (e.touches.length > 0 && gameRunning && player) {
            isTouching = true;
            const coords = getCanvasCoordinates(e.touches[0]);
            touchStartX = coords.x;
            touchStartY = coords.y;
        }
    }, { passive: false });
    
    canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (isTouching && e.touches.length > 0 && gameRunning && player) {
            const coords = getCanvasCoordinates(e.touches[0]);
            const touchX = coords.x;
            const touchY = coords.y;
            
            // 计算移动距离
            const deltaX = touchX - touchStartX;
            const deltaY = touchY - touchStartY;
            
            // 直接移动玩家汽车（根据触摸移动距离）
            player.x += deltaX;
            player.y += deltaY;
            
            // 边界限制
            if (player.x < 0) {
                player.x = 0;
            }
            if (player.x > CANVAS_WIDTH - player.width) {
                player.x = CANVAS_WIDTH - player.width;
            }
            if (player.y < 100) {
                player.y = 100;
            }
            if (player.y > CANVAS_HEIGHT - player.height - 20) {
                player.y = CANVAS_HEIGHT - player.height - 20;
            }
            
            // 更新汽车角度（根据横向移动方向）
            if (Math.abs(deltaX) > 1) {
                const targetAngle = (deltaX / 30) * 0.3;
                player.angle = Math.max(-0.3, Math.min(0.3, targetAngle));
            } else {
                player.angle *= 0.8; // 逐渐恢复到直行状态
            }
            
            // 生成尾气效果（横向移动时）
            if (Math.abs(deltaX) > 2) {
                const leftExhaustX = player.x + 8;
                const rightExhaustX = player.x + player.width - 8;
                const exhaustY = player.y + player.height - 5;
                player.exhaustParticles.push(new ExhaustParticle(leftExhaustX, exhaustY, player.angle));
                player.exhaustParticles.push(new ExhaustParticle(rightExhaustX, exhaustY, player.angle));
            }
            
            // 更新触摸起始点为当前位置（实现连续跟随）
            touchStartX = touchX;
            touchStartY = touchY;
        }
    }, { passive: false });
    
    canvas.addEventListener('touchend', (e) => {
        e.preventDefault();
        isTouching = false;
        // 手指离开后，角度逐渐恢复为0
        if (player) {
            player.angle *= 0.5;
        }
    }, { passive: false });
    
    canvas.addEventListener('touchcancel', (e) => {
        e.preventDefault();
        isTouching = false;
        if (player) {
            player.angle *= 0.5;
        }
    }, { passive: false });
    
    // 鼠标控制（用于PC测试）
    let mouseStartX = 0;
    let mouseStartY = 0;
    let isMouseDown = false;
    
    canvas.addEventListener('mousedown', (e) => {
        if (gameRunning && player) {
            isMouseDown = true;
            const coords = getCanvasCoordinates(e);
            mouseStartX = coords.x;
            mouseStartY = coords.y;
        }
    });
    
    canvas.addEventListener('mousemove', (e) => {
        if (isMouseDown && gameRunning && player) {
            const coords = getCanvasCoordinates(e);
            const mouseX = coords.x;
            const mouseY = coords.y;
            
            // 计算移动距离
            const deltaX = mouseX - mouseStartX;
            const deltaY = mouseY - mouseStartY;
            
            // 直接移动玩家汽车
            player.x += deltaX;
            player.y += deltaY;
            
            // 边界限制
            if (player.x < 0) {
                player.x = 0;
            }
            if (player.x > CANVAS_WIDTH - player.width) {
                player.x = CANVAS_WIDTH - player.width;
            }
            if (player.y < 100) {
                player.y = 100;
            }
            if (player.y > CANVAS_HEIGHT - player.height - 20) {
                player.y = CANVAS_HEIGHT - player.height - 20;
            }
            
            // 更新汽车角度
            if (Math.abs(deltaX) > 1) {
                const targetAngle = (deltaX / 30) * 0.3;
                player.angle = Math.max(-0.3, Math.min(0.3, targetAngle));
            } else {
                player.angle *= 0.8;
            }
            
            // 生成尾气效果
            if (Math.abs(deltaX) > 2) {
                const leftExhaustX = player.x + 8;
                const rightExhaustX = player.x + player.width - 8;
                const exhaustY = player.y + player.height - 5;
                player.exhaustParticles.push(new ExhaustParticle(leftExhaustX, exhaustY, player.angle));
                player.exhaustParticles.push(new ExhaustParticle(rightExhaustX, exhaustY, player.angle));
            }
            
            // 更新鼠标起始点
            mouseStartX = mouseX;
            mouseStartY = mouseY;
        }
    });
    
    canvas.addEventListener('mouseup', (e) => {
        isMouseDown = false;
        if (player) {
            player.angle *= 0.5;
        }
    });
    
    canvas.addEventListener('mouseleave', (e) => {
        isMouseDown = false;
        if (player) {
            player.angle *= 0.5;
        }
    });
}

// 生成道具
function spawnPowerUp() {
    const types = ['shield', 'health', 'gun'];
    const type = types[Math.floor(Math.random() * types.length)];
    
    // 在道路中间位置生成
    const t = Math.random();
    const roadWidthAtY = PERSPECTIVE.roadWidthTop + (PERSPECTIVE.roadWidthBottom - PERSPECTIVE.roadWidthTop) * 0;
    const roadLeftEdge = (CANVAS_WIDTH - roadWidthAtY) / 2;
    const x = roadLeftEdge + roadWidthAtY * (0.3 + t * 0.4); // 在道路中间40%区域
    
    powerUps.push(new PowerUp(x, PERSPECTIVE.roadStartY, type));
}

// 创建爆炸效果
function createExplosion(x, y) {
    for (let i = 0; i < 20; i++) {
        const colors = ['#ff6b6b', '#feca57', '#ff9ff3', '#48dbfb', '#fff'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        particles.push(new Particle(x, y, color));
    }
    playExplosionSound();
}

// 播放爆炸音效(使用Web Audio API生成)
function playExplosionSound() {
    try {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        oscillator.frequency.setValueAtTime(200, audioContext.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(50, audioContext.currentTime + 0.2);
        
        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);
        
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.2);
    } catch (e) {
        console.log('音效播放失败');
    }
}

// 生成障碍物
function spawnObstacle() {
    // 60%概率生成车辆，40%概率生成其他障碍物
    const isVehicle = Math.random() < 0.6;
    
    let type, width, height;
    
    if (isVehicle) {
        // 车辆类型（小汽车70%，大卡车30%）
        const isSmallCar = Math.random() < 0.7;
        
        if (isSmallCar) {
            type = 'car';
            width = 40;   // 小汽车宽度
            height = 60;  // 小汽车高度 (卡车的2/3)
        } else {
            type = 'truck';
            width = 60;   // 卡车宽度
            height = 100; // 卡车高度
        }
    } else {
        // 其他障碍物类型(只剩行人和动物)
        const types = ['pedestrian', 'animal'];
        type = types[Math.floor(Math.random() * types.length)];
        
        switch(type) {
            case 'pedestrian':
                width = 35;
                height = 50;
                break;
            case 'animal':
                width = 40;
                height = 35;
                break;
        }
    }
    
    // 随机选择位置：可以在车道上或虚线位置
    const positionType = Math.random();
    let x;
    
    if (positionType < 0.7) {
        // 70%概率在车道中间
        const lane = Math.floor(Math.random() * LANE_COUNT);
        x = lane * LANE_WIDTH + (LANE_WIDTH - width) / 2;
    } else {
        // 30%概率在虚线处（车道分界线）
        const dividerIndex = Math.floor(Math.random() * (LANE_COUNT - 1));
        x = (dividerIndex + 1) * LANE_WIDTH - width / 2;
    }
    
    // 从道路尽头(天际线下方道路开始处)刷新障碍物
    obstacles.push(new Obstacle(x, PERSPECTIVE.roadStartY, width, height, type));
}

// 初始化树木(沿道路分布)
function spawnInitialTrees() {
    // 左侧树木 - 沿着道路从远到近分布
    for (let i = 0; i < 15; i++) {
        const types = ['pine', 'plane'];  // 只保留松树和梧桐树
        const type = types[Math.floor(Math.random() * types.length)];
        
        const y = PERSPECTIVE.roadStartY + (CANVAS_HEIGHT - PERSPECTIVE.roadStartY) * (i / 15);
        
        leftTrees.push(new Tree(0, y, type, 'left'));
    }
    
    // 右侧树木 - 沿着道路从远到近分布
    for (let i = 0; i < 15; i++) {
        const types = ['pine', 'plane'];  // 只保留松树和梧桐树
        const type = types[Math.floor(Math.random() * types.length)];
        
        const y = PERSPECTIVE.roadStartY + (CANVAS_HEIGHT - PERSPECTIVE.roadStartY) * (i / 15);
        
        rightTrees.push(new Tree(0, y, type, 'right'));
    }
}

// 生成树木
function spawnTree(side) {
    const types = ['pine', 'plane'];  // 只保留松树和梧桐树
    const type = types[Math.floor(Math.random() * types.length)];
    
    // 从道路远端(天际线下方)开始生成,和障碍物一样
    const y = PERSPECTIVE.roadStartY;
    
    const tree = new Tree(0, y, type, side);
    if (side === 'left') {
        leftTrees.push(tree);
    } else {
        rightTrees.push(tree);
    }
}

// 碰撞检测
function checkCollision(rect1, rect2) {
    return rect1.x < rect2.x + rect2.width &&
           rect1.x + rect1.width > rect2.x &&
           rect1.y < rect2.y + rect2.height &&
           rect1.y + rect1.height > rect2.y;
}

// 创建爆炸粒子效果
function createExplosion(x, y, color) {
    for (let i = 0; i < 20; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// 游戏主循环
function gameLoop() {
    if (!gameRunning) return;
    
    // 清空画布
    ctx.fillStyle = '#2d3436';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    
    // 绘制天空区域
    const skyGradient = ctx.createLinearGradient(0, 0, 0, PERSPECTIVE.horizonY);
    skyGradient.addColorStop(0, '#1a1a2e');
    skyGradient.addColorStop(1, '#2d3e50');
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, CANVAS_WIDTH, PERSPECTIVE.horizonY);
    
    // 绘制天际线(得分下方5像素的水平线)
    ctx.strokeStyle = '#4a5568';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, PERSPECTIVE.horizonY);
    ctx.lineTo(CANVAS_WIDTH, PERSPECTIVE.horizonY);
    ctx.stroke();
    
    // 绘制透视道路
    ctx.fillStyle = '#3d4449';
    ctx.beginPath();
    const roadLeft = (CANVAS_WIDTH - PERSPECTIVE.roadWidthTop) / 2;
    const roadRight = roadLeft + PERSPECTIVE.roadWidthTop;
    const roadBottomLeft = (CANVAS_WIDTH - PERSPECTIVE.roadWidthBottom) / 2;
    const roadBottomRight = roadBottomLeft + PERSPECTIVE.roadWidthBottom;
    
    ctx.moveTo(roadLeft, PERSPECTIVE.roadStartY);
    ctx.lineTo(roadRight, PERSPECTIVE.roadStartY);
    ctx.lineTo(roadBottomRight, CANVAS_HEIGHT);
    ctx.lineTo(roadBottomLeft, CANVAS_HEIGHT);
    ctx.closePath();
    ctx.fill();
    
    // 绘制道路边缘线
    ctx.strokeStyle = '#636e72';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(roadLeft, PERSPECTIVE.roadStartY);
    ctx.lineTo(roadBottomLeft, CANVAS_HEIGHT);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(roadRight, PERSPECTIVE.roadStartY);
    ctx.lineTo(roadBottomRight, CANVAS_HEIGHT);
    ctx.stroke();
    
    // 更新和绘制道路标记
    roadMarkers.forEach(marker => {
        marker.update();
        marker.draw();
    });
    
    // 更新和绘制左侧树木
    leftTrees = leftTrees.filter(tree => {
        tree.update();
        tree.draw();
        return tree.y < CANVAS_HEIGHT + 100;
    });
    
    // 更新和绘制右侧树木
    rightTrees = rightTrees.filter(tree => {
        tree.update();
        tree.draw();
        return tree.y < CANVAS_HEIGHT + 100;
    });
    
    // 随机生成新树木(从道路远端)
    if (Math.random() < 0.05) {  // 提高生成频率
        spawnTree('left');
    }
    if (Math.random() < 0.05) {
        spawnTree('right');
    }
    
    // 生成新障碍物（增加生成频率）
    frameCount++;
    const spawnRate = Math.max(20, 60 - Math.floor(score / 100)); // 更频繁的生成
    if (frameCount % spawnRate === 0) {
        spawnObstacle();
    }
    
    // 每300帧生成一个道具
    if (frameCount % 300 === 0) {
        spawnPowerUp();
    }
    
    // 更新无敌状态
    if (isInvincible) {
        invincibleTimer--;
        if (invincibleTimer <= 0) {
            isInvincible = false;
        }
    }
    
    // 机枪自动射击
    if (hasGun && gunBullets > 0) {
        gunFireTimer++;
        if (gunFireTimer >= gunFireRate) {
            gunFireTimer = 0;
            gunBullets--;
            const playerBounds = player.getBounds();
            bullets.push(new Bullet(playerBounds.x + playerBounds.width / 2, playerBounds.y));
            if (gunBullets === 0) {
                hasGun = false;
            }
        }
    }
    
    // 更新和绘制子弹
    bullets = bullets.filter(bullet => {
        bullet.update();
        bullet.draw();
        
        // 检测子弹与障碍物碰撞
        for (let i = obstacles.length - 1; i >= 0; i--) {
            if (checkCollision(bullet.getBounds(), obstacles[i].getBounds())) {
                const obs = obstacles[i];
                createExplosion(obs.getBounds().x + obs.getBounds().width / 2, obs.y);
                obstacles.splice(i, 1);
                return false; // 移除子弹
            }
        }
        
        return bullet.y > PERSPECTIVE.roadStartY;
    });
    
    // 更新和绘制道具
    powerUps = powerUps.filter(powerUp => {
        powerUp.update();
        powerUp.draw();
        
        // 检测玩家与道具碰撞
        if (checkCollision(player.getBounds(), powerUp.getBounds())) {
            const playerBounds = player.getBounds();
            const centerX = playerBounds.x + playerBounds.width / 2;
            const centerY = playerBounds.y + playerBounds.height / 2;
            
            switch(powerUp.type) {
                case 'shield':
                    isInvincible = true;
                    invincibleTimer = invincibleDuration;
                    floatingTexts.push(new FloatingText(centerX, centerY, '无敌5秒', '#FFD700'));
                    break;
                case 'health':
                    if (playerLives < maxLives) {
                        playerLives++;
                        updateLivesDisplay();
                    }
                    floatingTexts.push(new FloatingText(centerX, centerY, '+1生命', '#FFD700'));
                    break;
                case 'gun':
                    hasGun = true;
                    gunBullets = 20;
                    gunFireTimer = 0;
                    floatingTexts.push(new FloatingText(centerX, centerY, '机枪×20', '#FFD700'));
                    break;
            }
            return false;
        }
        
        return powerUp.y < CANVAS_HEIGHT + 100;
    });
    
    // 更新和绘制障碍物
    obstacles = obstacles.filter(obstacle => {
        obstacle.update();
        obstacle.draw();
        
        // 检测碰撞(只有非无敌状态才会受伤)
        if (!isInvincible && checkCollision(player.getBounds(), obstacle.getBounds())) {
            const obsBounds = obstacle.getBounds();
            createExplosion(obsBounds.x + obsBounds.width / 2, obsBounds.y + obsBounds.height / 2);
            
            // 减少生命
            playerLives--;
            updateLivesDisplay();
            
            if (playerLives <= 0) {
                gameOver();
            } else {
                // 触发短暂无敌
                isInvincible = true;
                invincibleTimer = 60; // 1秒无敌时间
            }
            
            return false; // 移除障碍物
        }
        
        // 计分
        if (!obstacle.passed && obstacle.y > player.y + player.height) {
            obstacle.passed = true;
            score += 10;
            document.getElementById('score').textContent = score;
            
            // 每200分速度递增1.1倍
            if (Math.floor(score / 200) > Math.floor(lastSpeedUpScore / 200)) {
                speedMultiplier *= 1.1;
                gameSpeed = baseSpeed * speedMultiplier;
                lastSpeedUpScore = score;
            }
        }
        
        return obstacle.y < CANVAS_HEIGHT + 100;
    });
    
    // 更新和绘制玩家
    player.update();
    player.draw();
    
    // 绘制无敌护盾效果
    if (isInvincible && invincibleTimer > 60) { // 只有道具无敌才显示护盾,碰撞后的短暂无敌不显示
        const playerBounds = player.getBounds();
        const centerX = playerBounds.x + playerBounds.width / 2;
        const centerY = playerBounds.y + playerBounds.height / 2;
        const radius = Math.max(playerBounds.width, playerBounds.height) * 0.7;
        
        ctx.save();
        ctx.strokeStyle = `rgba(0, 255, 255, ${0.3 + Math.sin(frameCount * 0.2) * 0.3})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
    
    // 更新和绘制浮动文字
    floatingTexts = floatingTexts.filter(text => {
        text.update();
        text.draw();
        return text.life > 0;
    });
    
    // 更新和绘制粒子
    particles = particles.filter(particle => {
        particle.update();
        particle.draw();
        return particle.life > 0;
    });
    
    // 绘制速度线效果
    if (gameSpeed > 8) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
            const x = Math.random() * CANVAS_WIDTH;
            const y = Math.random() * CANVAS_HEIGHT;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + 30);
            ctx.stroke();
        }
    }
    
    // 更新速度显示 (速度倍数 × 30 km/h)
    const speedKmh = Math.round(speedMultiplier * 30);
    document.getElementById('speed').textContent = `×${speedMultiplier.toFixed(1)}  ${speedKmh}km/h`;
    
    requestAnimationFrame(gameLoop);
}

// 更新生命显示
function updateLivesDisplay() {
    const livesContainer = document.getElementById('lives');
    livesContainer.innerHTML = '';
    for (let i = 0; i < playerLives; i++) {
        livesContainer.innerHTML += '❤️';
    }
}

// 开始游戏
function startGame() {
    document.getElementById('startScreen').classList.add('hidden');
    
    player = new PlayerCar();
    // 初始化法拉利图片（如果已加载）
    player.initImage();
    
    obstacles = [];
    particles = [];
    leftTrees = [];
    rightTrees = [];
    powerUps = [];
    bullets = [];
    floatingTexts = [];
    score = 0;
    speedMultiplier = 1.0;  // 重置速度倍数
    gameSpeed = baseSpeed * speedMultiplier;
    frameCount = 0;
    gameRunning = true;
    lastSpeedUpScore = 0;  // 重置上次加速分数
    
    // 重置生命和状态
    playerLives = 3;
    isInvincible = false;
    invincibleTimer = 0;
    hasGun = false;
    gunBullets = 0;
    gunFireTimer = 0;
    
    updateLivesDisplay();
    
    // 重新初始化左右两侧树木
    spawnInitialTrees();
    
    document.getElementById('score').textContent = score;
    document.getElementById('speed').textContent = `×${speedMultiplier.toFixed(1)}  ${Math.round(speedMultiplier * 30)}km/h`;
    
    gameLoop();
}

// 游戏结束
function gameOver() {
    gameRunning = false;
    
    // 创建爆炸效果
    createExplosion(player.x + player.width/2, player.y + player.height/2, '#e74c3c');
    createExplosion(player.x + player.width/2, player.y + player.height/2, '#f1c40f');
    
    // 绘制最后一帧以显示爆炸
    particles.forEach(particle => {
        particle.update();
        particle.draw();
    });
    
    // 更新高分
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('carRaceHighScore', highScore);
        document.getElementById('highScore').textContent = highScore;
    }
    
    document.getElementById('finalScore').textContent = score;
    document.getElementById('gameOver').style.display = 'block';
}

// 重新开始
function restartGame() {
    document.getElementById('gameOver').style.display = 'none';
    startGame();
}

// 页面加载完成后初始化
window.onload = init;
