import { WebSocketGateway, WebSocketServer, SubscribeMessage, MessageBody, ConnectedSocket } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({ cors: { origin: '*' } })
export class RealtimeGateway {
  @WebSocketServer()
  server: Server;

  @SubscribeMessage('join_dashboard')
  handleJoin(@MessageBody() data: { dashboardId: string }, @ConnectedSocket() client: Socket) {
    if (data?.dashboardId) {
      client.join(`dashboard:${data.dashboardId}`);
    }
    return { joined: data?.dashboardId };
  }

  emitDashboardUpdate(dashboardId: string, payload: any) {
    this.server?.to(`dashboard:${dashboardId}`).emit('dashboard_updated', payload);
  }

  emitCommentAdded(dashboardId: string, comment: any) {
    this.server?.to(`dashboard:${dashboardId}`).emit('comment_added', comment);
  }
}
