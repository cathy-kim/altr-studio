/** 경로로 글 파일을 읽고 쓰는 최소 포트. 팩 파일 읽기(node)와 기억 저장소가 같이 쓴다. */
export interface TextFiles {
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
}
