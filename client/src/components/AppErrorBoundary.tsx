import { Component, type ReactNode } from 'react';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface Props {
  children: ReactNode;
  onRecover: () => void;
}

interface State {
  failed: boolean;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <Card className="max-w-md">
          <CardHeader>
            <CircleAlert className="mb-2 size-8 text-destructive" />
            <CardTitle>Раздел не удалось отобразить</CardTitle>
            <CardDescription>Остальное приложение продолжает работать. Вернитесь в комнату и повторите действие.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button className="gap-2" onClick={() => {
              this.setState({ failed: false });
              this.props.onRecover();
            }}><RotateCcw />Вернуться в комнату</Button>
          </CardContent>
        </Card>
      </div>
    );
  }
}
