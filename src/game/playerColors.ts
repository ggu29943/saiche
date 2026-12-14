// 联机玩家的颜色（按房间里的顺序分配）：房间列表、比赛中的昵称和小地图圆点共用，车身用玩家所选涂装。
export const PLAYER_COLORS = ['#FF4D2E', '#7FD1FF', '#C9A2FF', '#FFC94D', '#6BE38A', '#FF7FC4', '#4DE0D0', '#F2F2F2'] as const;
export const playerColor = (index: number) => PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
